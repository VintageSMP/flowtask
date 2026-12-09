import AsyncStorage from '@react-native-async-storage/async-storage';

import { newId } from '@/lib/id';
import { dataStorage } from '@/lib/storage';
import { useTaskStore } from '@/store/taskStore';
import { at } from './helpers';

const store = () => useTaskStore.getState();
const get = (id: string) => store().tasks[id];

beforeEach(() => {
  store().resetData();
});

describe('newId', () => {
  it('always returns unique, well-formed UUIDs', () => {
    const ids = new Set(Array.from({ length: 500 }, () => newId()));
    expect(ids.size).toBe(500);
    for (const id of ids) expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
  });
});

describe('task CRUD', () => {
  it('creates a task with sane defaults and marks it dirty', () => {
    const t = store().addTask({ title: '  Write   report  ' });
    expect(t.title).toBe('Write report');
    expect(t).toMatchObject({ priority: 'medium', estimateMin: 30, completedAt: null, deletedAt: null, dirty: true, pinned: false });
    expect(get(t.id)).toEqual(t);
  });

  it('enforces a 5 minute minimum estimate', () => {
    const t = store().addTask({ title: 'x', estimateMin: 1 });
    expect(t.estimateMin).toBe(5);
    store().updateTask(t.id, { estimateMin: 2 });
    expect(get(t.id).estimateMin).toBe(5);
  });

  it('updates fields, bumps updatedAt and re-marks dirty', async () => {
    const t = store().addTask({ title: 'a' });
    store().markSynced({ tasks: { [t.id]: get(t.id).updatedAt }, projects: {} });
    expect(get(t.id).dirty).toBe(false);
    await new Promise((r) => setTimeout(r, 5));
    store().updateTask(t.id, { title: 'b', priority: 'urgent' });
    expect(get(t.id)).toMatchObject({ title: 'b', priority: 'urgent', dirty: true });
    expect(get(t.id).updatedAt > t.updatedAt).toBe(true);
  });

  it('ignores updates to unknown ids', () => {
    store().updateTask('nope', { title: 'x' });
    expect(Object.keys(store().tasks)).toHaveLength(0);
  });

  it('soft-deletes and can restore (undo)', () => {
    const t = store().addTask({ title: 'a' });
    const removed = store().deleteTask(t.id);
    expect(removed?.id).toBe(t.id);
    expect(get(t.id).deletedAt).not.toBeNull();
    expect(store().deleteTask(t.id)).toBeUndefined(); // already deleted
    store().restoreTask(t.id);
    expect(get(t.id).deletedAt).toBeNull();
  });

  it('duplicates a task with fresh ids and unchecked subtasks', () => {
    const t = store().addTask({ title: 'Plan', subtasks: [{ id: 's1', title: 'one', done: true }] });
    const copy = store().duplicateTask(t.id)!;
    expect(copy.id).not.toBe(t.id);
    expect(copy.title).toBe('Plan (copy)');
    expect(copy.subtasks[0]).toMatchObject({ title: 'one', done: false });
    expect(copy.subtasks[0].id).not.toBe('s1');
  });
});

describe('completion', () => {
  it('toggles completion on and off', () => {
    const t = store().addTask({ title: 'a' });
    store().toggleTask(t.id);
    expect(get(t.id).completedAt).not.toBeNull();
    store().toggleTask(t.id);
    expect(get(t.id).completedAt).toBeNull();
  });

  it('toggles subtasks', () => {
    const t = store().addTask({ title: 'a', subtasks: [{ id: 's1', title: 'x', done: false }] });
    store().toggleSubtask(t.id, 's1');
    expect(get(t.id).subtasks[0].done).toBe(true);
    store().toggleSubtask(t.id, 's1');
    expect(get(t.id).subtasks[0].done).toBe(false);
  });

  it('completing a recurring task creates the next occurrence', () => {
    const due = at(2099, 3, 10, 9, 0);
    const t = store().addTask({
      title: 'Standup',
      dueAt: due.toISOString(),
      recurrence: { freq: 'daily', interval: 1 },
      subtasks: [{ id: 's1', title: 'notes', done: true }],
    });
    store().toggleTask(t.id);
    const done = get(t.id);
    expect(done.completedAt).not.toBeNull();
    expect(done.spawnedNextId).not.toBeNull();
    const next = get(done.spawnedNextId as string);
    expect(new Date(next.dueAt as string)).toEqual(at(2099, 3, 11, 9, 0));
    expect(next.completedAt).toBeNull();
    expect(next.subtasks[0].done).toBe(false);
    expect(next.recurrence).toEqual(t.recurrence);
  });

  it('does not create duplicates when completing, undoing and completing again', () => {
    const t = store().addTask({ title: 'r', dueAt: at(2099, 3, 10, 9).toISOString(), recurrence: { freq: 'daily', interval: 1 } });
    store().toggleTask(t.id);
    store().toggleTask(t.id); // undo
    store().toggleTask(t.id); // complete again
    const live = Object.values(store().tasks).filter((x) => !x.deletedAt);
    expect(live).toHaveLength(2); // the original + exactly one next occurrence
  });

  it('undo removes the untouched auto-created occurrence but keeps an edited one', () => {
    const a = store().addTask({ title: 'r', dueAt: at(2099, 3, 10, 9).toISOString(), recurrence: { freq: 'daily', interval: 1 } });
    store().toggleTask(a.id);
    const nextId = get(a.id).spawnedNextId as string;
    store().toggleTask(a.id);
    expect(get(nextId).deletedAt).not.toBeNull();

    const b = store().addTask({ title: 'r2', dueAt: at(2099, 4, 10, 9).toISOString(), recurrence: { freq: 'daily', interval: 1 } });
    store().toggleTask(b.id);
    const nextB = get(b.id).spawnedNextId as string;
    store().updateTask(nextB, { title: 'edited' });
    store().toggleTask(b.id);
    expect(get(nextB).deletedAt).toBeNull();
  });

  it('jumps ahead when a recurring task is completed long after its deadline', () => {
    const t = store().addTask({ title: 'old', dueAt: at(2020, 1, 1, 9).toISOString(), recurrence: { freq: 'daily', interval: 1 } });
    store().toggleTask(t.id);
    const next = get(get(t.id).spawnedNextId as string);
    expect(new Date(next.dueAt as string).getTime()).toBeGreaterThanOrEqual(new Date(new Date().setHours(0, 0, 0, 0)).getTime());
  });

  it('stops creating occurrences after `until`', () => {
    const t = store().addTask({
      title: 'finite',
      dueAt: at(2099, 3, 10, 9).toISOString(),
      recurrence: { freq: 'daily', interval: 1, until: at(2099, 3, 10, 23, 59).toISOString() },
    });
    store().toggleTask(t.id);
    expect(get(t.id).spawnedNextId).toBeNull();
    expect(Object.keys(store().tasks)).toHaveLength(1);
  });

  it('keeps a pinned recurring task at the same wall-clock time', () => {
    const t = store().addTask({
      title: 'gym',
      dueAt: at(2099, 3, 10, 18).toISOString(),
      scheduledStart: at(2099, 3, 10, 7).toISOString(),
      scheduledEnd: at(2099, 3, 10, 8).toISOString(),
      pinned: true,
      recurrence: { freq: 'daily', interval: 1 },
    });
    store().toggleTask(t.id);
    const next = get(get(t.id).spawnedNextId as string);
    expect(new Date(next.scheduledStart as string)).toEqual(at(2099, 3, 11, 7));
    expect(new Date(next.scheduledEnd as string)).toEqual(at(2099, 3, 11, 8));
    expect(next.pinned).toBe(true);
  });
});

describe('scheduling helpers', () => {
  it('applies placements but never moves pinned, completed or deleted tasks', () => {
    const free = store().addTask({ title: 'free' });
    const pinned = store().addTask({ title: 'pinned', pinned: true, scheduledStart: at(2026, 3, 11, 9).toISOString(), scheduledEnd: at(2026, 3, 11, 10).toISOString() });
    const done = store().addTask({ title: 'done' });
    store().toggleTask(done.id);
    const gone = store().addTask({ title: 'gone' });
    store().deleteTask(gone.id);
    const start = at(2026, 3, 12, 9);
    const end = at(2026, 3, 12, 9, 30);
    store().applyPlacements([free, pinned, done, gone].map((t) => ({ taskId: t.id, start, end })));
    expect(get(free.id).scheduledStart).toBe(start.toISOString());
    expect(get(pinned.id).scheduledStart).toBe(at(2026, 3, 11, 9).toISOString());
    expect(get(done.id).scheduledStart).toBeNull();
    expect(get(gone.id).scheduledStart).toBeNull();
  });

  it('clears schedules including the pin', () => {
    const t = store().addTask({ title: 'p', pinned: true, scheduledStart: at(2026, 3, 11, 9).toISOString(), scheduledEnd: at(2026, 3, 11, 10).toISOString() });
    store().clearSchedule([t.id]);
    expect(get(t.id)).toMatchObject({ scheduledStart: null, scheduledEnd: null, pinned: false });
  });
});

describe('projects', () => {
  it('deleting a project keeps its tasks and unassigns them', () => {
    const p = store().addProject({ name: 'Work', color: '#8B5CF6' });
    const t = store().addTask({ title: 'a', projectId: p.id });
    store().deleteProject(p.id);
    expect(store().projects[p.id].deletedAt).not.toBeNull();
    expect(get(t.id).projectId).toBeNull();
    expect(get(t.id).deletedAt).toBeNull();
  });
});

describe('persistence', () => {
  const KEY = 'flowtask.data.v1';

  it('writes to storage and restores after a restart', async () => {
    const t = store().addTask({ title: 'persist me' });
    await dataStorage.flush();

    // What a real restart sees: the bytes on disk, and an empty process.
    const onDisk = await AsyncStorage.getItem(KEY);
    expect(onDisk).toContain('persist me');

    useTaskStore.setState({ tasks: {} });
    await dataStorage.flush(); // the empty state is persisted too; put the original bytes back
    await AsyncStorage.setItem(KEY, onDisk as string);

    await useTaskStore.persist.rehydrate();
    expect(get(t.id)?.title).toBe('persist me');
    expect(useTaskStore.getState().hydrated).toBe(true);
  });

  it('does not persist the transient hydrated flag', async () => {
    store().addTask({ title: 'x' });
    await dataStorage.flush();
    const onDisk = JSON.parse((await AsyncStorage.getItem(KEY)) as string);
    expect(onDisk.state.hydrated).toBeUndefined();
  });
});

describe('edit timestamps', () => {
  it('are strictly increasing even for edits within the same millisecond', () => {
    const t = store().addTask({ title: 'a' });
    let prev = get(t.id).updatedAt;
    for (let i = 0; i < 20; i++) {
      store().updateTask(t.id, { title: `v${i}` });
      const cur = get(t.id).updatedAt;
      expect(cur > prev).toBe(true);
      prev = cur;
    }
  });
});

describe('schedule snapshots (undo for auto-planning)', () => {
  it('restores the exact previous schedule, including pin state', () => {
    const { snapshotSchedules } = require('@/store/taskStore') as typeof import('@/store/taskStore');
    const a = store().addTask({ title: 'a', scheduledStart: at(2026, 3, 11, 9).toISOString(), scheduledEnd: at(2026, 3, 11, 10).toISOString() });
    const b = store().addTask({ title: 'b' });
    const snap = snapshotSchedules(Object.values(store().tasks), [a.id, b.id]);
    store().applyPlacements([
      { taskId: a.id, start: at(2026, 3, 12, 9), end: at(2026, 3, 12, 10) },
      { taskId: b.id, start: at(2026, 3, 12, 10), end: at(2026, 3, 12, 11) },
    ]);
    expect(get(b.id).scheduledStart).not.toBeNull();
    store().restoreSchedules(snap);
    expect(get(a.id).scheduledStart).toBe(a.scheduledStart);
    expect(get(a.id).scheduledEnd).toBe(a.scheduledEnd);
    expect(get(b.id)).toMatchObject({ scheduledStart: null, scheduledEnd: null, pinned: false });
    expect(get(b.id).dirty).toBe(true);
  });
});
