import { PAGE_SIZE, syncOnce } from '@/features/sync/engine';
import { rowToTask, taskToRow } from '@/features/sync/mapping';
import { __setRemoteForTests, requestSync, useSyncStore } from '@/features/sync/syncService';
import { useAuthStore } from '@/store/authStore';
import { useSettingsStore } from '@/store/settingsStore';
import { useTaskStore } from '@/store/taskStore';
import type { User } from '@supabase/supabase-js';

import { FakeRemote } from './fakeRemote';
import { makeTask } from './helpers';

const tasks = () => useTaskStore.getState();
const live = () => Object.values(tasks().tasks).filter((t) => !t.deletedAt);

/** Simulates installing the app fresh on another device (or after signing out). */
function wipeDevice() {
  tasks().resetData();
  useSettingsStore.getState().reset();
}

beforeEach(() => {
  wipeDevice();
  __setRemoteForTests(null);
});

describe('push', () => {
  it('uploads local records and clears their dirty flag', async () => {
    const remote = new FakeRemote('u1');
    const p = tasks().addProject({ name: 'Work', color: '#8B5CF6' });
    const t = tasks().addTask({ title: 'a', projectId: p.id });
    const report = await syncOnce(remote, 'u1');
    expect(report.pushed).toBe(2);
    expect(remote.tables.tasks.get(t.id)).toMatchObject({ title: 'a', user_id: 'u1', project_id: p.id });
    expect(tasks().tasks[t.id].dirty).toBe(false);
    expect(tasks().projects[p.id].dirty).toBe(false);
    expect(tasks().ownerId).toBe('u1');
  });

  it('a second sync with nothing changed does no work', async () => {
    const remote = new FakeRemote('u1');
    tasks().addTask({ title: 'a' });
    await syncOnce(remote, 'u1');
    remote.calls.upsertTasks = 0;
    const report = await syncOnce(remote, 'u1');
    expect(report.pushed).toBe(0);
    expect(remote.calls.upsertTasks).toBe(0);
  });

  it('keeps an edit made while the upload was in flight dirty', async () => {
    const remote = new FakeRemote('u1');
    const t = tasks().addTask({ title: 'v1' });
    remote.beforeUpsertTasks = () => {
      // user edits while the request is on the wire
      tasks().updateTask(t.id, { title: 'v2-edited-during-upload' });
      // make sure updatedAt really differs
      useTaskStore.setState((s) => ({ tasks: { ...s.tasks, [t.id]: { ...s.tasks[t.id], updatedAt: new Date(Date.now() + 1000).toISOString() } } }));
    };
    await syncOnce(remote, 'u1');
    expect(tasks().tasks[t.id].dirty).toBe(true); // newer edit must still be pending
    remote.beforeUpsertTasks = null;
    await syncOnce(remote, 'u1');
    expect(tasks().tasks[t.id].dirty).toBe(false);
    expect((remote.tables.tasks.get(t.id) as { title: string }).title).toBe('v2-edited-during-upload');
  });

  it('keeps data dirty when the network fails, then succeeds on retry', async () => {
    const remote = new FakeRemote('u1');
    const t = tasks().addTask({ title: 'offline edit' });
    remote.failNext = new Error('Network request failed');
    await expect(syncOnce(remote, 'u1')).rejects.toThrow('Network');
    expect(tasks().tasks[t.id].dirty).toBe(true);
    await syncOnce(remote, 'u1');
    expect(tasks().tasks[t.id].dirty).toBe(false);
    expect(remote.tables.tasks.has(t.id)).toBe(true);
  });
});

describe('pull and merge', () => {
  it('pulls server data onto a fresh device and advances the cursor', async () => {
    const remote = new FakeRemote('u1');
    tasks().addTask({ title: 'from device A' });
    await syncOnce(remote, 'u1');

    wipeDevice(); // device B
    const report = await syncOnce(remote, 'u1');
    expect(report.pulled).toBe(1);
    expect(live().map((t) => t.title)).toEqual(['from device A']);
    expect(live()[0].dirty).toBe(false);
    expect(tasks().cursors.tasks).not.toBeNull();

    remote.calls.fetchTasks = 0;
    const again = await syncOnce(remote, 'u1');
    expect(again.pulled).toBe(0);
  });

  it('remote wins when it is newer (last write wins)', async () => {
    const remote = new FakeRemote('u1');
    const t = tasks().addTask({ title: 'original' });
    await syncOnce(remote, 'u1');
    remote.serverEdit(t.id, { title: 'edited elsewhere', updated_at: new Date(Date.now() + 60_000).toISOString() });
    await syncOnce(remote, 'u1');
    expect(tasks().tasks[t.id].title).toBe('edited elsewhere');
  });

  it('local wins when it is newer and is pushed back', async () => {
    const remote = new FakeRemote('u1');
    const t = tasks().addTask({ title: 'original' });
    await syncOnce(remote, 'u1');
    remote.serverEdit(t.id, { title: 'stale remote edit', updated_at: new Date(Date.now() - 3_600_000).toISOString() });
    tasks().updateTask(t.id, { title: 'newer local edit' });
    await syncOnce(remote, 'u1');
    expect(tasks().tasks[t.id].title).toBe('newer local edit');
    expect((remote.tables.tasks.get(t.id) as { title: string }).title).toBe('newer local edit');
  });

  it('propagates deletes between devices', async () => {
    const remote = new FakeRemote('u1');
    const t = tasks().addTask({ title: 'to delete' });
    await syncOnce(remote, 'u1');

    wipeDevice(); // device B pulls, deletes, syncs
    await syncOnce(remote, 'u1');
    tasks().deleteTask(t.id);
    await syncOnce(remote, 'u1');

    wipeDevice(); // device A (fresh) sees the tombstone, not the task
    await syncOnce(remote, 'u1');
    expect(live()).toHaveLength(0);
    expect(tasks().tasks[t.id]?.deletedAt).toBeTruthy();
  });

  it('pages through more rows than one page, even with identical server timestamps', async () => {
    const remote = new FakeRemote('u1');
    remote.freezeClock = true; // every row gets the same server_updated_at
    const total = PAGE_SIZE * 2 + 37;
    const rows = Array.from({ length: total }, (_, i) => taskToRow(makeTask({ id: `t-${String(i).padStart(5, '0')}`, title: `T${i}`, updatedAt: '2026-01-01T00:00:00.000Z' }), 'u1'));
    await remote.upsertTasks(rows);
    await syncOnce(remote, 'u1');
    expect(live()).toHaveLength(total);
    expect(new Set(live().map((t) => t.id)).size).toBe(total);
  });

  it('never hands a record to the wrong account', async () => {
    const remoteA = new FakeRemote('userA');
    tasks().addTask({ title: "A's private task" });
    await syncOnce(remoteA, 'userA');

    // Same device, someone else signs in.
    const remoteB = new FakeRemote('userB');
    await syncOnce(remoteB, 'userB');
    expect(live()).toHaveLength(0);
    expect(remoteB.tables.tasks.size).toBe(0);
    expect(tasks().ownerId).toBe('userB');
  });
});

describe('guest data', () => {
  it('is adopted into the account on first sign-in', async () => {
    const remote = new FakeRemote('u1');
    const t = tasks().addTask({ title: 'made while signed out' });
    expect(tasks().ownerId).toBeNull();
    // simulate it having been synced=false already; also verify not-dirty guest data would be re-flagged
    useTaskStore.setState((s) => ({ tasks: { ...s.tasks, [t.id]: { ...s.tasks[t.id], dirty: false } } }));
    await syncOnce(remote, 'u1');
    expect(remote.tables.tasks.has(t.id)).toBe(true);
  });
});

describe('settings sync', () => {
  it('pushes local changes and pulls them on another device', async () => {
    const remote = new FakeRemote('u1');
    useSettingsStore.getState().update({ workStartMin: 8 * 60, displayName: 'Sam' });
    await syncOnce(remote, 'u1');
    expect(useSettingsStore.getState().dirty).toBe(false);

    wipeDevice();
    await syncOnce(remote, 'u1');
    expect(useSettingsStore.getState().settings).toMatchObject({ workStartMin: 480, displayName: 'Sam' });
  });
});

describe('row mapping', () => {
  it('round-trips a task', () => {
    const t = makeTask({
      recurrence: { freq: 'weekly', interval: 2, weekdays: [1, 3], until: '2027-01-01T00:00:00.000Z' },
      subtasks: [{ id: 's', title: 'x', done: true }],
      dueAt: '2026-03-11T10:00:00.000Z',
      reminderMin: 15,
    });
    const back = rowToTask(taskToRow(t, 'u1'));
    expect(back).toEqual(t);
  });

  it('survives malformed server data without throwing', () => {
    const row = {
      ...taskToRow(makeTask(), 'u1'),
      priority: 'bogus',
      estimate_min: NaN,
      recurrence: { freq: 'hourly' },
      subtasks: 'not an array',
      updated_at: '2026-03-11T10:00:00.123456+00:00',
    };
    const t = rowToTask(row as never);
    expect(t.priority).toBe('medium');
    expect(t.estimateMin).toBe(30);
    expect(t.recurrence).toBeNull();
    expect(t.subtasks).toEqual([]);
    expect(t.updatedAt).toBe('2026-03-11T10:00:00.123Z'); // normalised so string comparison is safe
  });
});

describe('sync service', () => {
  const fakeUser = { id: 'u1' } as User;

  beforeEach(() => {
    useAuthStore.setState({ user: fakeUser, status: 'signedIn' });
    useSyncStore.getState().set({ status: 'idle', lastError: null, lastSyncedAt: null });
  });
  afterEach(() => {
    useAuthStore.setState({ user: null, status: 'signedOut' });
  });

  it('syncs when signed in and records the time', async () => {
    const remote = new FakeRemote('u1');
    __setRemoteForTests(remote);
    tasks().addTask({ title: 'a' });
    await requestSync();
    expect(useSyncStore.getState()).toMatchObject({ status: 'idle', lastError: null });
    expect(useSyncStore.getState().lastSyncedAt).not.toBeNull();
    expect(remote.tables.tasks.size).toBe(1);
  });

  it('reports a friendly error and keeps data when the server is unreachable', async () => {
    const remote = new FakeRemote('u1');
    __setRemoteForTests(remote);
    const t = tasks().addTask({ title: 'a' });
    remote.failNext = new Error('Network request failed');
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    await requestSync();
    warn.mockRestore();
    expect(useSyncStore.getState().status).toBe('error');
    expect(useSyncStore.getState().lastError).toMatch(/saved on this device/i);
    expect(tasks().tasks[t.id].dirty).toBe(true);
  });

  it('does nothing when signed out', async () => {
    useAuthStore.setState({ user: null, status: 'signedOut' });
    const remote = new FakeRemote('u1');
    __setRemoteForTests(remote);
    tasks().addTask({ title: 'a' });
    await requestSync();
    expect(remote.tables.tasks.size).toBe(0);
  });

  it('still syncs after an early return while signed out (regression: stuck in-flight flag)', async () => {
    const remote = new FakeRemote('u1');
    __setRemoteForTests(remote);
    useAuthStore.setState({ user: null, status: 'signedOut' });
    await requestSync(); // returns before its first await
    await requestSync();
    useAuthStore.setState({ user: fakeUser, status: 'signedIn' });
    tasks().addTask({ title: 'after sign-in' });
    await requestSync();
    expect(remote.tables.tasks.size).toBe(1);
  });

  it('coalesces overlapping requests and still picks up edits made in between', async () => {
    const remote = new FakeRemote('u1');
    __setRemoteForTests(remote);
    tasks().addTask({ title: 'first' });
    const p1 = requestSync();
    tasks().addTask({ title: 'second' });
    const p2 = requestSync();
    await Promise.all([p1, p2]);
    expect(remote.tables.tasks.size).toBe(2);
  });
});
