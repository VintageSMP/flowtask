import { BACKUP_FILE_NAME, MAX_BACKUP_CHARS, describeImport, parseBackup, serializeBackup } from '@/features/backup/backup';
import { defaultSettings, useSettingsStore } from '@/store/settingsStore';
import { useTaskStore } from '@/store/taskStore';
import type { Project } from '@/types';

import { makeTask } from './helpers';

const NOW = new Date('2026-12-10T10:00:00.000Z');
const project = (over: Partial<Project> = {}): Project => ({
  id: 'p1',
  name: 'Work',
  color: '#8B5CF6',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  deletedAt: null,
  ...over,
});

describe('serialize / parse round trip', () => {
  it('returns the same tasks, projects and settings', () => {
    const tasks = [
      makeTask({
        id: 'a',
        title: 'Plan trip',
        priority: 'high',
        projectId: 'p1',
        dueAt: '2026-12-20T09:00:00.000Z',
        scheduledStart: '2026-12-11T09:00:00.000Z',
        scheduledEnd: '2026-12-11T09:30:00.000Z',
        pinned: true,
        reminderMin: 15,
        recurrence: { freq: 'weekly', interval: 2, weekdays: [1, 3], until: '2027-01-01T00:00:00.000Z' },
        subtasks: [{ id: 's1', title: 'Book flights', done: true }],
        notes: 'Window seat',
      }),
      makeTask({ id: 'b', title: 'Pay rent', completedAt: '2026-12-01T08:00:00.000Z' }),
    ];
    const settings = { ...defaultSettings(), displayName: 'Sam', updatedAt: '2026-12-01T00:00:00.000Z' };
    const res = parseBackup(serializeBackup(tasks, [project()], settings, NOW), NOW);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.tasks).toEqual(tasks);
    expect(res.projects).toEqual([project()]);
    expect(res.settings?.displayName).toBe('Sam');
    expect(res.skipped).toBe(0);
  });

  it('leaves deleted tasks out of the file and strips local-only flags', () => {
    const json = serializeBackup([makeTask({ id: 'x', dirty: true }), makeTask({ id: 'gone', deletedAt: '2026-02-01T00:00:00.000Z' })], [], defaultSettings(), NOW);
    expect(json).not.toContain('"dirty"');
    expect(json).not.toContain('"gone"');
  });

  it('uses the documented file name', () => {
    expect(BACKUP_FILE_NAME).toBe('FlowTask-backup.json');
  });
});

describe('parseBackup rejects bad files with a clear message', () => {
  it.each([
    ['not json', 'this is not json {'],
    ['wrong app', JSON.stringify({ app: 'Other', version: 1, tasks: [] })],
    ['no app', JSON.stringify([1, 2, 3])],
    ['unknown version', JSON.stringify({ app: 'FlowTask', version: 0 })],
    ['string version', JSON.stringify({ app: 'FlowTask', version: '1' })],
  ])('%s', (_n, content) => {
    const res = parseBackup(content);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.message.length).toBeGreaterThan(10);
  });

  it('refuses files from a newer app version', () => {
    const res = parseBackup(JSON.stringify({ app: 'FlowTask', version: 2, tasks: [] }));
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.message).toMatch(/newer version/i);
  });

  it('refuses oversized input', () => {
    expect(parseBackup('x'.repeat(MAX_BACKUP_CHARS + 1)).ok).toBe(false);
  });
});

describe('parseBackup repairs or skips damaged records', () => {
  const wrap = (tasks: unknown[], projects: unknown[] = [], settings?: unknown) => JSON.stringify({ app: 'FlowTask', version: 1, tasks, projects, settings });

  it('skips records without id or title and counts them', () => {
    const res = parseBackup(wrap([{ id: 'ok', title: 'Fine' }, { title: 'no id' }, { id: 'no-title' }, { id: 'blank', title: '   ' }, 42, null, 'str']), NOW);
    expect(res.ok && res.tasks.map((t) => t.id)).toEqual(['ok']);
    expect(res.ok && res.skipped).toBe(6);
  });

  it('repairs invalid field values instead of trusting them', () => {
    const res = parseBackup(
      wrap([
        {
          id: 't',
          title: 'Messy',
          priority: 'whenever',
          estimateMin: 99999,
          reminderMin: -5,
          dueAt: 'not a date',
          scheduledStart: '2026-12-11T10:00:00.000Z',
          scheduledEnd: '2026-12-11T09:00:00.000Z',
          pinned: true,
          recurrence: { freq: 'hourly', interval: 3 },
          subtasks: [{ id: 's', title: 'ok', done: 'yes' }, { nope: 1 }, 7],
          createdAt: 'garbage',
        },
      ]),
      NOW,
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const t = res.tasks[0];
    expect(t.priority).toBe('medium');
    expect(t.estimateMin).toBe(24 * 60);
    expect(t.reminderMin).toBe(0);
    expect(t.dueAt).toBeNull();
    expect(t.scheduledStart).toBeNull();
    expect(t.scheduledEnd).toBeNull();
    expect(t.pinned).toBe(false);
    expect(t.recurrence).toBeNull();
    expect(t.subtasks).toEqual([{ id: 's', title: 'ok', done: false }]);
    expect(t.createdAt).toBe(NOW.toISOString());
    expect(t.updatedAt).toBe(t.createdAt);
  });

  it('cleans recurrence weekdays and interval', () => {
    const res = parseBackup(wrap([{ id: 'r', title: 'Repeat', recurrence: { freq: 'weekly', interval: 0, weekdays: [1, 1, 9, -1, 3, 'x'] } }]), NOW);
    expect(res.ok && res.tasks[0].recurrence).toEqual({ freq: 'weekly', interval: 1, weekdays: [1, 3] });
  });

  it('ignores prototype-pollution style keys', () => {
    const content = '{"app":"FlowTask","version":1,"tasks":[{"id":"p","title":"x","__proto__":{"polluted":true},"constructor":{"prototype":{"polluted":true}}}],"projects":[]}';
    const res = parseBackup(content, NOW);
    expect(res.ok).toBe(true);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    if (res.ok) expect(Object.keys(res.tasks[0])).not.toContain('constructor');
  });

  it('fixes project colour and name', () => {
    const res = parseBackup(wrap([], [{ id: 'p', name: 'Home', color: 'red' }, { id: 'q', name: '' }]), NOW);
    expect(res.ok && res.projects).toHaveLength(1);
    expect(res.ok && res.projects[0].color).toBe('#8B5CF6');
    expect(res.ok && res.skipped).toBe(1);
  });

  it('sanitises settings and treats an undated block as old so it never overwrites newer local settings', () => {
    const res = parseBackup(wrap([], [], { workStartMin: -50, workEndMin: 5000, workDays: [1, 2, 99] }), NOW);
    expect(res.ok).toBe(true);
    if (!res.ok || !res.settings) throw new Error('expected settings');
    expect(res.settings.workStartMin).toBe(0);
    expect(res.settings.workEndMin).toBe(24 * 60);
    expect(res.settings.workDays).toEqual([1, 2]);
    expect(res.settings.updatedAt).toBe(new Date(0).toISOString());
  });

  it('tolerates missing arrays', () => {
    const res = parseBackup(JSON.stringify({ app: 'FlowTask', version: 1 }), NOW);
    expect(res.ok && res.tasks).toEqual([]);
  });
});

describe('describeImport', () => {
  it('words the result for each case', () => {
    expect(describeImport({ tasksChanged: 0, projectsChanged: 0, tasksTotal: 0 })).toMatch(/empty/);
    expect(describeImport({ tasksChanged: 0, projectsChanged: 0, tasksTotal: 5 })).toMatch(/already on this device/);
    expect(describeImport({ tasksChanged: 1, projectsChanged: 0, tasksTotal: 1 })).toBe('Restored 1 task.');
    expect(describeImport({ tasksChanged: 12, projectsChanged: 2, tasksTotal: 12 })).toBe('Restored 12 tasks and 2 projects.');
  });
});

describe('merging into the stores', () => {
  beforeEach(() => {
    useTaskStore.getState().resetData();
    useSettingsStore.getState().reset();
  });

  it('adds missing records, marks them unsynced and is idempotent', () => {
    const incoming = { tasks: [makeTask({ id: 'a' }), makeTask({ id: 'b' })], projects: [project()] };
    const first = useTaskStore.getState().importRecords(incoming);
    expect(first).toEqual({ tasksChanged: 2, projectsChanged: 1, tasksTotal: 2 });
    expect(useTaskStore.getState().tasks.a.dirty).toBe(true);
    expect(useTaskStore.getState().importRecords(incoming)).toEqual({ tasksChanged: 0, projectsChanged: 0, tasksTotal: 2 });
  });

  it('keeps the newer edit and never deletes anything local', () => {
    useTaskStore.setState({
      tasks: {
        keep: { ...makeTask({ id: 'keep', title: 'Local newer' }), updatedAt: '2026-06-01T00:00:00.000Z' },
        old: { ...makeTask({ id: 'old', title: 'Local older' }), updatedAt: '2026-01-01T00:00:00.000Z' },
        only: makeTask({ id: 'only', title: 'Only local' }),
      },
    });
    useTaskStore.getState().importRecords({
      tasks: [
        { ...makeTask({ id: 'keep', title: 'Backup older' }), updatedAt: '2026-03-01T00:00:00.000Z' },
        { ...makeTask({ id: 'old', title: 'Backup newer' }), updatedAt: '2026-03-01T00:00:00.000Z' },
      ],
      projects: [],
    });
    const t = useTaskStore.getState().tasks;
    expect(t.keep.title).toBe('Local newer');
    expect(t.old.title).toBe('Backup newer');
    expect(t.only.title).toBe('Only local');
  });

  it('does not resurrect a task that was deleted after the backup was made', () => {
    useTaskStore.setState({ tasks: { x: { ...makeTask({ id: 'x' }), updatedAt: '2026-09-01T00:00:00.000Z', deletedAt: '2026-09-01T00:00:00.000Z' } } });
    useTaskStore.getState().importRecords({ tasks: [{ ...makeTask({ id: 'x' }), updatedAt: '2026-05-01T00:00:00.000Z' }], projects: [] });
    expect(useTaskStore.getState().tasks.x.deletedAt).not.toBeNull();
  });

  it('applies backed-up settings only when they are newer', () => {
    const s = useSettingsStore.getState();
    expect(s.importSettings({ ...defaultSettings(), displayName: 'Restored', updatedAt: '2026-05-01T00:00:00.000Z' })).toBe(true);
    expect(useSettingsStore.getState().settings.displayName).toBe('Restored');
    expect(useSettingsStore.getState().dirty).toBe(true);
    expect(s.importSettings({ ...defaultSettings(), displayName: 'Stale', updatedAt: '2026-01-01T00:00:00.000Z' })).toBe(false);
    expect(useSettingsStore.getState().settings.displayName).toBe('Restored');
  });
});
