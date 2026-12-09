import { MIN, parseISO } from '@/lib/dates';
import { newId } from '@/lib/id';
import type { NewTaskInput, TaskPatch } from '@/store/taskStore';
import type { Priority, Recurrence, RecurrenceFreq, Subtask, Task } from '@/types';

/** Editable form state for a task. Plain values only, so it is easy to test. */
export interface TaskDraft {
  title: string;
  notes: string;
  priority: Priority;
  projectId: string | null;
  category: string;
  dueAt: Date | null;
  estimateMin: number;
  /** Manually chosen start. null = let the planner decide. */
  startAt: Date | null;
  /** True when the existing slot came from the planner and the user has not set their own. */
  keepAutoSlot: boolean;
  reminderMin: number | null;
  repeat: { freq: RecurrenceFreq; interval: number; weekdays: number[]; until: Date | null } | null;
  subtasks: Subtask[];
}

export const REMINDER_OPTIONS: { value: number | null; label: string }[] = [
  { value: null, label: 'None' },
  { value: 0, label: 'At time' },
  { value: 5, label: '5 min' },
  { value: 15, label: '15 min' },
  { value: 30, label: '30 min' },
  { value: 60, label: '1 hour' },
  { value: 1440, label: '1 day' },
];

export const ESTIMATE_PRESETS = [15, 30, 45, 60, 90, 120];

export function emptyDraft(overrides: Partial<TaskDraft> = {}): TaskDraft {
  return {
    title: '',
    notes: '',
    priority: 'medium',
    projectId: null,
    category: '',
    dueAt: null,
    estimateMin: 30,
    startAt: null,
    keepAutoSlot: false,
    reminderMin: null,
    repeat: null,
    subtasks: [],
    ...overrides,
  };
}

export function draftFromTask(t: Task): TaskDraft {
  const r = t.recurrence;
  return {
    title: t.title,
    notes: t.notes,
    priority: t.priority,
    projectId: t.projectId,
    category: t.category ?? '',
    dueAt: parseISO(t.dueAt),
    estimateMin: t.estimateMin,
    startAt: t.pinned ? parseISO(t.scheduledStart) : null,
    keepAutoSlot: !t.pinned && !!t.scheduledStart,
    reminderMin: t.reminderMin,
    repeat: r ? { freq: r.freq, interval: r.interval, weekdays: r.weekdays ?? [], until: parseISO(r.until ?? null) } : null,
    subtasks: t.subtasks.map((s) => ({ ...s })),
  };
}

export type DraftErrors = Partial<Record<'title' | 'reminder' | 'repeat' | 'subtasks', string>>;

export const LIMITS = { title: 300, notes: 5000, category: 60, subtasks: 50 } as const;

export function validateDraft(d: TaskDraft): DraftErrors {
  const errors: DraftErrors = {};
  const title = d.title.replace(/\s+/g, ' ').trim();
  if (!title) errors.title = 'Give your task a title.';
  else if (title.length > LIMITS.title) errors.title = `Keep the title under ${LIMITS.title} characters.`;
  // A reminder needs a time to count back from.
  if (d.reminderMin !== null && !d.startAt && !d.dueAt && !d.keepAutoSlot) {
    errors.reminder = 'Set a deadline or start time to use a reminder.';
  }
  if (d.repeat) {
    if (d.repeat.freq === 'weekly' && d.repeat.interval < 1) errors.repeat = 'Repeat interval must be at least 1.';
    if (d.repeat.until && d.dueAt && d.repeat.until.getTime() < d.dueAt.getTime()) errors.repeat = 'The repeat end date is before the deadline.';
  }
  if (d.subtasks.length > LIMITS.subtasks) errors.subtasks = `At most ${LIMITS.subtasks} subtasks.`;
  return errors;
}

function buildRecurrence(d: TaskDraft): Recurrence | null {
  if (!d.repeat) return null;
  const r: Recurrence = { freq: d.repeat.freq, interval: Math.max(1, Math.round(d.repeat.interval)) };
  if (d.repeat.freq === 'weekly' && d.repeat.weekdays.length > 0) r.weekdays = [...new Set(d.repeat.weekdays)].sort();
  if (d.repeat.until) r.until = d.repeat.until.toISOString();
  return r;
}

function cleanSubtasks(d: TaskDraft): Subtask[] {
  return d.subtasks
    .map((s) => ({ ...s, title: s.title.replace(/\s+/g, ' ').trim() }))
    .filter((s) => s.title.length > 0);
}

/**
 * Slot rules:
 *  - a manual start pins the task for `estimateMin` minutes: the planner never moves it
 *  - no manual start but the planner placed it before: keep that slot, resized if the estimate changed
 *  - otherwise unscheduled
 */
function buildSlot(d: TaskDraft, existing?: Task): { scheduledStart: string | null; scheduledEnd: string | null; pinned: boolean } {
  const dur = Math.max(5, Math.round(d.estimateMin)) * MIN;
  if (d.startAt) {
    return { scheduledStart: d.startAt.toISOString(), scheduledEnd: new Date(d.startAt.getTime() + dur).toISOString(), pinned: true };
  }
  if (d.keepAutoSlot && existing?.scheduledStart) {
    const s = new Date(existing.scheduledStart);
    return { scheduledStart: s.toISOString(), scheduledEnd: new Date(s.getTime() + dur).toISOString(), pinned: false };
  }
  return { scheduledStart: null, scheduledEnd: null, pinned: false };
}

export function draftToNewTask(d: TaskDraft): NewTaskInput {
  const slot = buildSlot(d);
  return {
    title: d.title,
    notes: d.notes.trim(),
    priority: d.priority,
    projectId: d.projectId,
    category: d.category.trim() || null,
    dueAt: d.dueAt ? d.dueAt.toISOString() : null,
    estimateMin: d.estimateMin,
    ...slot,
    reminderMin: d.reminderMin,
    recurrence: buildRecurrence(d),
    subtasks: cleanSubtasks(d),
  };
}

export function draftToPatch(d: TaskDraft, existing: Task): TaskPatch {
  const slot = buildSlot(d, existing);
  return {
    title: d.title,
    notes: d.notes.trim(),
    priority: d.priority,
    projectId: d.projectId,
    category: d.category.trim() || null,
    dueAt: d.dueAt ? d.dueAt.toISOString() : null,
    estimateMin: d.estimateMin,
    ...slot,
    reminderMin: d.reminderMin,
    recurrence: buildRecurrence(d),
    subtasks: cleanSubtasks(d),
  };
}

export function newSubtask(title = ''): Subtask {
  return { id: newId(), title, done: false };
}

/** True when the draft differs from where it started (drives the "discard changes?" prompt). */
export function isDraftDirty(a: TaskDraft, b: TaskDraft): boolean {
  const norm = (d: TaskDraft) =>
    JSON.stringify({ ...d, dueAt: d.dueAt?.getTime() ?? null, startAt: d.startAt?.getTime() ?? null, repeat: d.repeat ? { ...d.repeat, until: d.repeat.until?.getTime() ?? null } : null });
  return norm(a) !== norm(b);
}
