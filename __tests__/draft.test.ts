import { draftFromTask, draftToNewTask, draftToPatch, emptyDraft, isDraftDirty, newSubtask, validateDraft } from '@/features/tasks/draft';
import { at, makeTask } from './helpers';

describe('validateDraft', () => {
  it('requires a title and trims whitespace-only ones', () => {
    expect(validateDraft(emptyDraft()).title).toBeTruthy();
    expect(validateDraft(emptyDraft({ title: '    ' })).title).toBeTruthy();
    expect(validateDraft(emptyDraft({ title: 'Ok' })).title).toBeUndefined();
  });
  it('limits the title length', () => {
    expect(validateDraft(emptyDraft({ title: 'x'.repeat(301) })).title).toMatch(/under 300/);
    expect(validateDraft(emptyDraft({ title: 'x'.repeat(300) })).title).toBeUndefined();
  });
  it('a reminder needs a time to count back from', () => {
    expect(validateDraft(emptyDraft({ title: 'a', reminderMin: 15 })).reminder).toBeTruthy();
    expect(validateDraft(emptyDraft({ title: 'a', reminderMin: 15, dueAt: at(2026, 3, 12, 9) })).reminder).toBeUndefined();
    expect(validateDraft(emptyDraft({ title: 'a', reminderMin: 15, startAt: at(2026, 3, 12, 9) })).reminder).toBeUndefined();
    expect(validateDraft(emptyDraft({ title: 'a', reminderMin: 15, keepAutoSlot: true })).reminder).toBeUndefined();
  });
  it('rejects a repeat end before the deadline', () => {
    const d = emptyDraft({ title: 'a', dueAt: at(2026, 3, 12), repeat: { freq: 'daily', interval: 1, weekdays: [], until: at(2026, 3, 10) } });
    expect(validateDraft(d).repeat).toBeTruthy();
  });
});

describe('slots', () => {
  it('a manual start pins the task for its estimate', () => {
    const input = draftToNewTask(emptyDraft({ title: 'a', estimateMin: 45, startAt: at(2026, 3, 12, 9) }));
    expect(input.pinned).toBe(true);
    expect(input.scheduledStart).toBe(at(2026, 3, 12, 9).toISOString());
    expect(input.scheduledEnd).toBe(at(2026, 3, 12, 9, 45).toISOString());
  });

  it('no start means unscheduled and unpinned', () => {
    const input = draftToNewTask(emptyDraft({ title: 'a' }));
    expect(input).toMatchObject({ scheduledStart: null, scheduledEnd: null, pinned: false });
  });

  it('keeps a planner-made slot when editing other fields, resizing it for a new estimate', () => {
    const t = makeTask({ scheduledStart: at(2026, 3, 12, 10).toISOString(), scheduledEnd: at(2026, 3, 12, 10, 30).toISOString(), pinned: false });
    const d = draftFromTask(t);
    expect(d.keepAutoSlot).toBe(true);
    expect(d.startAt).toBeNull();
    const patch = draftToPatch({ ...d, title: 'renamed', estimateMin: 60 }, t);
    expect(patch.pinned).toBe(false);
    expect(patch.scheduledStart).toBe(t.scheduledStart);
    expect(patch.scheduledEnd).toBe(at(2026, 3, 12, 11).toISOString());
  });

  it('clearing a manual start releases the slot back to the planner', () => {
    const t = makeTask({ pinned: true, scheduledStart: at(2026, 3, 12, 10).toISOString(), scheduledEnd: at(2026, 3, 12, 11).toISOString() });
    const d = draftFromTask(t);
    expect(d.startAt).toEqual(at(2026, 3, 12, 10));
    const patch = draftToPatch({ ...d, startAt: null }, t);
    expect(patch).toMatchObject({ scheduledStart: null, scheduledEnd: null, pinned: false });
  });
});

describe('conversion', () => {
  it('round-trips a fully loaded task', () => {
    const t = makeTask({
      title: 'Full',
      notes: 'n',
      priority: 'urgent',
      projectId: 'p1',
      category: 'Deep work',
      dueAt: at(2026, 3, 20, 17).toISOString(),
      estimateMin: 90,
      reminderMin: 30,
      recurrence: { freq: 'weekly', interval: 2, weekdays: [3, 1], until: at(2026, 12, 31).toISOString() },
      subtasks: [{ id: 's1', title: 'one', done: true }],
    });
    const patch = draftToPatch(draftFromTask(t), t);
    expect(patch).toMatchObject({
      title: 'Full', notes: 'n', priority: 'urgent', projectId: 'p1', category: 'Deep work', dueAt: t.dueAt, estimateMin: 90, reminderMin: 30,
      recurrence: { freq: 'weekly', interval: 2, weekdays: [1, 3], until: at(2026, 12, 31).toISOString() },
    });
    expect(patch.subtasks).toEqual(t.subtasks);
  });

  it('drops blank subtasks, blank category, and weekday lists on non-weekly rules', () => {
    const input = draftToNewTask(
      emptyDraft({ title: 'a', category: '   ', subtasks: [newSubtask('  keep  '), newSubtask('   ')], repeat: { freq: 'daily', interval: 2, weekdays: [1, 2], until: null } }),
    );
    expect(input.category).toBeNull();
    expect(input.subtasks?.map((s) => s.title)).toEqual(['keep']);
    expect(input.recurrence).toEqual({ freq: 'daily', interval: 2 });
  });

  it('detects unsaved changes', () => {
    const a = emptyDraft({ title: 'x', dueAt: at(2026, 3, 12) });
    expect(isDraftDirty(a, { ...a, dueAt: new Date(a.dueAt!.getTime()) })).toBe(false);
    expect(isDraftDirty(a, { ...a, title: 'y' })).toBe(true);
    expect(isDraftDirty(a, { ...a, dueAt: null })).toBe(true);
  });
});
