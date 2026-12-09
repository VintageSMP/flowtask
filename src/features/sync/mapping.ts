import { sanitizeSettings } from '@/store/settingsStore';
import type { Priority, Project, Recurrence, Settings, Subtask, Task } from '@/types';

/** Row shapes as stored in Postgres (snake_case). */
export interface TaskRow {
  id: string;
  user_id: string;
  title: string;
  notes: string;
  priority: string;
  project_id: string | null;
  category: string | null;
  due_at: string | null;
  estimate_min: number;
  scheduled_start: string | null;
  scheduled_end: string | null;
  pinned: boolean;
  reminder_min: number | null;
  recurrence: unknown;
  subtasks: unknown;
  completed_at: string | null;
  spawned_next_id: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  server_updated_at?: string;
}

export interface ProjectRow {
  id: string;
  user_id: string;
  name: string;
  color: string;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  server_updated_at?: string;
}

const PRIORITY_SET = new Set<string>(['low', 'medium', 'high', 'urgent']);

/**
 * Postgres returns "2026-03-11T12:00:00.123456+00:00"; the app compares ISO strings
 * lexicographically, so everything is normalised to "...Z" with milliseconds.
 */
export function normalizeTimestamp(v: string | null | undefined): string | null {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function parseRecurrence(v: unknown): Recurrence | null {
  if (!v || typeof v !== 'object') return null;
  const r = v as Partial<Recurrence>;
  if (r.freq !== 'daily' && r.freq !== 'weekly' && r.freq !== 'monthly') return null;
  const interval = Number.isFinite(r.interval) ? Math.max(1, Math.floor(r.interval as number)) : 1;
  const weekdays = Array.isArray(r.weekdays) ? r.weekdays.filter((d): d is number => Number.isInteger(d) && d >= 0 && d <= 6) : undefined;
  return { freq: r.freq, interval, weekdays, until: normalizeTimestamp(r.until ?? null) };
}

function parseSubtasks(v: unknown): Subtask[] {
  if (!Array.isArray(v)) return [];
  return v
    .filter((s) => s && typeof s === 'object' && typeof (s as Subtask).id === 'string' && typeof (s as Subtask).title === 'string')
    .map((s) => ({ id: (s as Subtask).id, title: (s as Subtask).title, done: Boolean((s as Subtask).done) }));
}

export function taskToRow(t: Task, userId: string): TaskRow {
  return {
    id: t.id,
    user_id: userId,
    title: t.title,
    notes: t.notes,
    priority: t.priority,
    project_id: t.projectId,
    category: t.category,
    due_at: t.dueAt,
    estimate_min: t.estimateMin,
    scheduled_start: t.scheduledStart,
    scheduled_end: t.scheduledEnd,
    pinned: t.pinned,
    reminder_min: t.reminderMin,
    recurrence: t.recurrence,
    subtasks: t.subtasks,
    completed_at: t.completedAt,
    spawned_next_id: t.spawnedNextId,
    created_at: t.createdAt,
    updated_at: t.updatedAt,
    deleted_at: t.deletedAt,
  };
}

export function rowToTask(r: TaskRow): Task {
  const created = normalizeTimestamp(r.created_at) ?? new Date(0).toISOString();
  return {
    id: r.id,
    title: String(r.title ?? ''),
    notes: String(r.notes ?? ''),
    priority: (PRIORITY_SET.has(r.priority) ? r.priority : 'medium') as Priority,
    projectId: r.project_id ?? null,
    category: r.category ?? null,
    dueAt: normalizeTimestamp(r.due_at),
    estimateMin: Number.isFinite(r.estimate_min) ? Math.max(5, Math.round(r.estimate_min)) : 30,
    scheduledStart: normalizeTimestamp(r.scheduled_start),
    scheduledEnd: normalizeTimestamp(r.scheduled_end),
    pinned: Boolean(r.pinned),
    reminderMin: r.reminder_min === null || r.reminder_min === undefined ? null : Math.max(0, Math.round(r.reminder_min)),
    recurrence: parseRecurrence(r.recurrence),
    subtasks: parseSubtasks(r.subtasks),
    completedAt: normalizeTimestamp(r.completed_at),
    spawnedNextId: r.spawned_next_id ?? null,
    createdAt: created,
    updatedAt: normalizeTimestamp(r.updated_at) ?? created,
    deletedAt: normalizeTimestamp(r.deleted_at),
  };
}

export function projectToRow(p: Project, userId: string): ProjectRow {
  return {
    id: p.id,
    user_id: userId,
    name: p.name,
    color: p.color,
    created_at: p.createdAt,
    updated_at: p.updatedAt,
    deleted_at: p.deletedAt,
  };
}

export function rowToProject(r: ProjectRow): Project {
  const created = normalizeTimestamp(r.created_at) ?? new Date(0).toISOString();
  return {
    id: r.id,
    name: String(r.name ?? ''),
    color: /^#[0-9a-fA-F]{6}$/.test(r.color) ? r.color : '#8B5CF6',
    createdAt: created,
    updatedAt: normalizeTimestamp(r.updated_at) ?? created,
    deletedAt: normalizeTimestamp(r.deleted_at),
  };
}

export interface SettingsRow {
  user_id: string;
  settings: unknown;
  updated_at: string;
}

export function rowToSettings(r: SettingsRow): Settings | null {
  if (!r.settings || typeof r.settings !== 'object') return null;
  const updatedAt = normalizeTimestamp((r.settings as Partial<Settings>).updatedAt ?? r.updated_at) ?? new Date(0).toISOString();
  return sanitizeSettings({ ...(r.settings as Partial<Settings>), updatedAt });
}
