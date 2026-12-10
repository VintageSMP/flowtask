import { AppState } from 'react-native';

import { parseBackup } from '@/features/backup/backup';
import { AUTOSAVE_DELAY_MS, createBackupService, type BackupFs } from '@/features/backup/service';
import { useBackupStore } from '@/store/backupStore';
import { defaultSettings, useSettingsStore } from '@/store/settingsStore';
import { useTaskStore } from '@/store/taskStore';

import { makeTask } from './helpers';

/** In-memory stand-in for the device's folders and file picker. */
class FakeFs implements BackupFs {
  files = new Map<string, string>();
  writes = 0;
  nextFolder: { uri: string; name: string } | null = { uri: 'content://tree/docs', name: 'Documents' };
  nextPick: string | null = null;
  failWrite: Error | null = null;
  failRead: Error | null = null;
  /** Simulates a provider that does not truncate: the old tail survives a shorter write. */
  noTruncate = false;
  pickFolderError: Error | null = null;

  async pickFolder() {
    if (this.pickFolderError) throw this.pickFolderError;
    return this.nextFolder;
  }
  async readBackup(uri: string) {
    if (this.failRead) throw this.failRead;
    return this.files.get(uri) ?? null;
  }
  async writeBackup(uri: string, content: string) {
    if (this.failWrite) throw this.failWrite;
    this.writes++;
    const old = this.files.get(uri);
    this.files.set(uri, this.noTruncate && old && old.length > content.length ? content + old.slice(content.length) : content);
  }
  async pickFile() {
    return this.nextPick;
  }
}

const NOW = new Date('2026-12-10T10:00:00.000Z');
const FOLDER = 'content://tree/docs';

function setup() {
  const fs = new FakeFs();
  const svc = createBackupService(fs, () => NOW);
  return { fs, svc };
}
const addTask = (id: string, title = id, updatedAt = '2026-12-01T00:00:00.000Z') =>
  useTaskStore.setState((s) => ({ tasks: { ...s.tasks, [id]: { ...makeTask({ id, title }), updatedAt, createdAt: updatedAt } } }));
const stored = (fs: FakeFs) => {
  const raw = fs.files.get(FOLDER);
  if (raw === undefined) throw new Error('no backup file');
  const r = parseBackup(raw);
  if (!r.ok) throw new Error('unreadable backup');
  return r;
};

beforeEach(() => {
  useTaskStore.getState().resetData();
  useTaskStore.setState({ hydrated: true });
  useSettingsStore.getState().reset();
  useSettingsStore.setState({ hydrated: true });
  useBackupStore.getState().clearFolder();
});

describe('save', () => {
  it('does nothing until a folder was chosen', async () => {
    const { fs, svc } = setup();
    addTask('a');
    expect(await svc.save()).toEqual({ ok: true, skipped: 'no-folder' });
    expect(fs.writes).toBe(0);
  });

  it('writes a readable backup, verifies it and records the time', async () => {
    const { fs, svc } = setup();
    addTask('a', 'Buy milk');
    useBackupStore.getState().setFolder(FOLDER, 'Documents');
    expect(await svc.save()).toEqual({ ok: true });
    expect(stored(fs).tasks.map((t) => t.title)).toEqual(['Buy milk']);
    expect(useBackupStore.getState().lastBackupAt).toBe(NOW.toISOString());
    expect(useBackupStore.getState().lastError).toBeNull();
  });

  it('never replaces a backup with an empty app', async () => {
    const { fs, svc } = setup();
    fs.files.set(FOLDER, JSON.stringify({ app: 'FlowTask', version: 1, tasks: [{ id: 'precious', title: 'Precious' }], projects: [] }));
    useBackupStore.getState().setFolder(FOLDER, 'Documents');
    expect(await svc.save({ force: true })).toEqual({ ok: true, skipped: 'empty' });
    expect(fs.writes).toBe(0);
    expect(fs.files.get(FOLDER)).toContain('Precious');
  });

  it('skips unchanged data but writes again after an edit', async () => {
    const { fs, svc } = setup();
    addTask('a');
    useBackupStore.getState().setFolder(FOLDER, 'Documents');
    await svc.save();
    expect(await svc.save()).toEqual({ ok: true, skipped: 'unchanged' });
    expect(fs.writes).toBe(1);
    addTask('b', 'b', '2026-12-05T00:00:00.000Z');
    await svc.save();
    expect(fs.writes).toBe(2);
  });

  it('detects a write that left old bytes behind and reports it instead of claiming success', async () => {
    const { fs, svc } = setup();
    addTask('a', 'A long title that makes the first file longer than the second one');
    addTask('b');
    useBackupStore.getState().setFolder(FOLDER, 'Documents');
    await svc.save();
    fs.noTruncate = true;
    useTaskStore.setState((s) => ({ tasks: { ...s.tasks, a: { ...s.tasks.a, title: 'x', updatedAt: '2026-12-09T00:00:00.000Z' } } }));
    const res = await svc.save();
    expect(res.ok).toBe(false);
    expect(useBackupStore.getState().lastError).toMatch(/did not save correctly/);
  });

  it('turns a lost folder permission into a clear message', async () => {
    const { fs, svc } = setup();
    addTask('a');
    useBackupStore.getState().setFolder(FOLDER, 'Documents');
    fs.failWrite = new Error('Permission Denial: not allowed to access content://tree/docs');
    const res = await svc.save();
    expect(res.ok).toBe(false);
    expect(useBackupStore.getState().lastError).toMatch(/Choose the folder again/);
  });

  it('keeps going after a failure', async () => {
    const { fs, svc } = setup();
    addTask('a');
    useBackupStore.getState().setFolder(FOLDER, 'Documents');
    fs.failWrite = new Error('disk full');
    await svc.save();
    fs.failWrite = null;
    expect(await svc.save()).toEqual({ ok: true });
    expect(useBackupStore.getState().lastError).toBeNull();
  });

  it('serialises overlapping saves', async () => {
    const { fs, svc } = setup();
    addTask('a');
    useBackupStore.getState().setFolder(FOLDER, 'Documents');
    const results = await Promise.all([svc.save({ force: true }), svc.save({ force: true }), svc.save({ force: true })]);
    expect(results.every((r) => r.ok)).toBe(true);
    expect(fs.writes).toBe(3);
    expect(stored(fs).tasks).toHaveLength(1);
  });

  it('waits for data to load before writing', async () => {
    const { fs, svc } = setup();
    addTask('a');
    useTaskStore.setState({ hydrated: false });
    useBackupStore.getState().setFolder(FOLDER, 'Documents');
    await svc.save();
    expect(fs.writes).toBe(0);
  });
});

describe('setupFolder', () => {
  it('on a fresh install, restores what the folder already holds and keeps it in the new backup', async () => {
    const { fs, svc } = setup();
    // Previous installation left this file behind:
    fs.files.set(FOLDER, JSON.stringify({ app: 'FlowTask', version: 1, tasks: [{ id: 'old1', title: 'From before', updatedAt: '2026-11-01T00:00:00.000Z' }], projects: [] }));
    // Fresh app, empty, then the user picks the same folder again:
    const res = await svc.setupFolder();
    expect(res.ok).toBe(true);
    expect(res.ok && res.restored?.tasksChanged).toBe(1);
    expect(useTaskStore.getState().tasks.old1.title).toBe('From before');
    expect(stored(fs).tasks.map((t) => t.title)).toEqual(['From before']);
    expect(useBackupStore.getState().folderUri).toBe(FOLDER);
  });

  it('merges existing backup with data already on the phone', async () => {
    const { fs, svc } = setup();
    addTask('local');
    fs.files.set(FOLDER, JSON.stringify({ app: 'FlowTask', version: 1, tasks: [{ id: 'remote', title: 'Remote' }], projects: [] }));
    await svc.setupFolder();
    expect(stored(fs).tasks.map((t) => t.id).sort()).toEqual(['local', 'remote']);
  });

  it('refuses to overwrite a backup it cannot read', async () => {
    const { fs, svc } = setup();
    addTask('a');
    fs.files.set(FOLDER, 'corrupt {{{');
    const res = await svc.setupFolder();
    expect(res.ok).toBe(false);
    expect(fs.files.get(FOLDER)).toBe('corrupt {{{');
    expect(fs.writes).toBe(0);
    expect(useBackupStore.getState().folderUri).toBeNull();
  });

  it('starts a new backup in an empty folder', async () => {
    const { fs, svc } = setup();
    addTask('a');
    const res = await svc.setupFolder();
    expect(res).toEqual({ ok: true, restored: null });
    expect(stored(fs).tasks).toHaveLength(1);
  });

  it('treats a cancelled picker as a non-error', async () => {
    const { fs, svc } = setup();
    fs.nextFolder = null;
    expect(await svc.setupFolder()).toMatchObject({ ok: false, cancelled: true });
    fs.pickFolderError = new Error('The file picker was cancelled by the user');
    expect(await svc.setupFolder()).toMatchObject({ ok: false, cancelled: true });
    expect(useBackupStore.getState().folderUri).toBeNull();
  });

  it('reports an unreadable folder', async () => {
    const { fs, svc } = setup();
    fs.failRead = new Error('boom');
    const res = await svc.setupFolder();
    expect(res.ok).toBe(false);
    expect(useBackupStore.getState().folderUri).toBeNull();
  });
});

describe('restoreFromFile', () => {
  const file = (tasks: unknown[]) => JSON.stringify({ app: 'FlowTask', version: 1, tasks, projects: [], settings: { ...defaultSettings(), displayName: 'Back', updatedAt: '2026-11-01T00:00:00.000Z' } });

  it('restores tasks and settings from a picked file', async () => {
    const { fs, svc } = setup();
    fs.nextPick = file([{ id: 'a', title: 'One' }, { id: 'b', title: 'Two' }]);
    const res = await svc.restoreFromFile();
    expect(res.ok && res.counts.tasksChanged).toBe(2);
    expect(useTaskStore.getState().tasks.b.title).toBe('Two');
    expect(useSettingsStore.getState().settings.displayName).toBe('Back');
  });

  it('reports skipped entries and leaves good ones', async () => {
    const { fs, svc } = setup();
    fs.nextPick = file([{ id: 'a', title: 'One' }, { nope: true }]);
    const res = await svc.restoreFromFile();
    expect(res.ok && res.skipped).toBe(1);
    expect(Object.keys(useTaskStore.getState().tasks)).toEqual(['a']);
  });

  it('rejects the wrong kind of file without touching data', async () => {
    const { fs, svc } = setup();
    addTask('keep');
    fs.nextPick = '{"hello":"world"}';
    const res = await svc.restoreFromFile();
    expect(res.ok).toBe(false);
    expect(Object.keys(useTaskStore.getState().tasks)).toEqual(['keep']);
  });

  it('cancel is not an error', async () => {
    const { svc } = setup();
    expect(await svc.restoreFromFile()).toMatchObject({ ok: false, cancelled: true });
  });

  it('updates the backup file afterwards when automatic backup is on', async () => {
    const { fs, svc } = setup();
    addTask('local');
    useBackupStore.getState().setFolder(FOLDER, 'Documents');
    fs.nextPick = file([{ id: 'from-file', title: 'From file' }]);
    await svc.restoreFromFile();
    await svc.save(); // queue behind the save started by the restore
    expect(stored(fs).tasks.map((t) => t.id).sort()).toEqual(['from-file', 'local']);
  });
});

describe('automatic saving', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('saves a few seconds after changes, batching rapid edits', async () => {
    const { fs, svc } = setup();
    addTask('a');
    useBackupStore.getState().setFolder(FOLDER, 'Documents');
    const stop = svc.start();
    await jest.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS + 50); // catch-up save on launch
    const baseline = fs.writes;
    addTask('b', 'b', '2026-12-06T00:00:00.000Z');
    await jest.advanceTimersByTimeAsync(1000);
    addTask('c', 'c', '2026-12-07T00:00:00.000Z');
    await jest.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS + 50);
    expect(fs.writes).toBe(baseline + 1);
    expect(stored(fs).tasks.map((t) => t.id).sort()).toEqual(['a', 'b', 'c']);
    stop();
  });

  it('saves immediately when the app goes to the background', async () => {
    let handler: ((s: string) => void) | undefined;
    const spy = jest.spyOn(AppState, 'addEventListener').mockImplementation(((_: string, h: (s: string) => void) => {
      handler = h;
      return { remove: jest.fn() };
    }) as never);
    const { fs, svc } = setup();
    addTask('a');
    useBackupStore.getState().setFolder(FOLDER, 'Documents');
    const stop = svc.start();
    handler?.('background');
    await jest.advanceTimersByTimeAsync(10);
    expect(fs.writes).toBe(1);
    stop();
    spy.mockRestore();
  });

  it('does nothing when no folder is set and stops cleanly', async () => {
    const { fs, svc } = setup();
    const stop = svc.start();
    addTask('a');
    await jest.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS * 2);
    expect(fs.writes).toBe(0);
    stop();
  });

  it('turning backup off forgets the folder but leaves the file', async () => {
    const { fs, svc } = setup();
    addTask('a');
    await svc.setupFolder();
    svc.stopAutoBackup();
    expect(useBackupStore.getState().folderUri).toBeNull();
    expect(fs.files.get(FOLDER)).toBeDefined();
  });
});
