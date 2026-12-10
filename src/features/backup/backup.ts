import { buildExportBundle, toJSON } from '@/features/export/exporter';
import { sanitizeSettings } from '@/store/settingsStore';
import type { Priority, Project, Recurrence, Settings, Subtask, Task } from '@/types';

/**
 * Backup file format. It is the same bundle as "Export as JSON", so one file works for both.
 * Parsing is defensive: a damaged, hand-edited or foreign file must never crash the app or
 * inject malformed records, so every field is validated and repaired or the record is skipped.
 */

export const BACKUP_FILE_NAME = 'FlowTask-backup.json';
export const MAX_BACKUP_CHARS = 25_000_000;
export const MAX_TASKS = 20_000;
export const MAX_PROJECTS = 500;

export function serializeBackup(tasks: Task[], projects: Project[], settings: Settings, now: Date): string {
  return toJSON(buildExportBundle(tasks, projects, settings, now));
}

export interface ParsedBackup {
  tasks: Task[];
  projects: Project[];
  settings: Settings | null;
  exportedAt: string | null;
  /** Records that were unreadable and left out. */
  skipped: number;
}

export type ParseResult = ({ ok: true } & ParsedBackup) | { ok: false; message: string };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown, max: number): string | null => (typeof v === 'string' ? v.slice(0, max) : null);
const iso = (v: unknown): string | null => (typeof v === 'string' && v.length <= 40 && !Number.isNaN(Date.parse(v)) ? v : null);
const int = (v: unknown, lo: number, hi: number, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : fallback;
const PRIORITIES: readonly Priority[] = ['low', 'medium', 'high', 'urgent'];
const FREQS = ['daily', 'weekly', 'monthly'] as const;

function sanitizeRecurrence(v: unknown): Recurrence | null {
  if (!isObj(v)) return null;
  const freq = FREQS.find((f) => f === v.freq);
  if (!freq) return null;
  const out: Recurrence = { freq, interval: int(v.interval, 1, 365, 1) };
  if (Array.isArray(v.weekdays)) {
    out.weekdays = Array.from(new Set(v.weekdays.filter((d): d is number => Number.isInteger(d) && d >= 0 && d <= 6))).sort();
  }
  const until = iso(v.until);
  if (until) out.until = until;
  return out;
}

function sanitizeSubtasks(v: unknown): Subtask[] {
  if (!Array.isArray(v)) return [];
  const out: Subtask[] = [];
  for (const s of v.slice(0, 200)) {
    if (!isObj(s)) continue;
    const id = text(s.id, 100);
    const title = text(s.title, 500);
    if (id && title !== null) out.push({ id, title, done: s.done === true });
  }
  return out;
}

export function sanitizeTask(raw: unknown, fallbackNow: string): Task | null {
  if (!isObj(raw)) return null;
  const id = text(raw.id, 100);
  const title = text(raw.title, 500)?.trim();
  if (!id || !title) return null;
  const createdAt = iso(raw.createdAt) ?? fallbackNow;
  const start = iso(raw.scheduledStart);
  const end = iso(raw.scheduledEnd);
  const scheduled = start && end && Date.parse(end) > Date.parse(start);
  return {
    id,
    title,
    notes: text(raw.notes, 10_000) ?? '',
    priority: PRIORITIES.find((p) => p === raw.priority) ?? 'medium',
    projectId: text(raw.projectId, 100),
    category: text(raw.category, 100),
    dueAt: iso(raw.dueAt),
    estimateMin: int(raw.estimateMin, 1, 24 * 60, 30),
    scheduledStart: scheduled ? start : null,
    scheduledEnd: scheduled ? end : null,
    pinned: scheduled ? raw.pinned === true : false,
    reminderMin: raw.reminderMin === null || raw.reminderMin === undefined ? null : int(raw.reminderMin, 0, 7 * 24 * 60, 0),
    recurrence: sanitizeRecurrence(raw.recurrence),
    subtasks: sanitizeSubtasks(raw.subtasks),
    completedAt: iso(raw.completedAt),
    spawnedNextId: text(raw.spawnedNextId, 100),
    createdAt,
    updatedAt: iso(raw.updatedAt) ?? createdAt,
    deletedAt: iso(raw.deletedAt),
  };
}

export function sanitizeProject(raw: unknown, fallbackNow: string): Project | null {
  if (!isObj(raw)) return null;
  const id = text(raw.id, 100);
  const name = text(raw.name, 100)?.trim();
  if (!id || !name) return null;
  const createdAt = iso(raw.createdAt) ?? fallbackNow;
  return {
    id,
    name,
    color: typeof raw.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw.color) ? raw.color : '#8B5CF6',
    createdAt,
    updatedAt: iso(raw.updatedAt) ?? createdAt,
    deletedAt: iso(raw.deletedAt),
  };
}

export function parseBackup(content: string, now: Date = new Date()): ParseResult {
  if (content.length > MAX_BACKUP_CHARS) return { ok: false, message: 'That file is too large to be a FlowTask backup.' };
  let data: unknown;
  try {
    data = JSON.parse(content);
  } catch {
    return { ok: false, message: 'That file is not a valid FlowTask backup (it could not be read).' };
  }
  if (!isObj(data) || data.app !== 'FlowTask') return { ok: false, message: 'That file is not a FlowTask backup.' };
  if (typeof data.version !== 'number' || data.version < 1) return { ok: false, message: 'That backup has an unknown format.' };
  if (data.version > 1) return { ok: false, message: 'That backup was made by a newer version of FlowTask. Update the app and try again.' };

  const stamp = now.toISOString();
  const rawTasks = Array.isArray(data.tasks) ? data.tasks : [];
  const rawProjects = Array.isArray(data.projects) ? data.projects : [];
  let skipped = Math.max(0, rawTasks.length - MAX_TASKS) + Math.max(0, rawProjects.length - MAX_PROJECTS);

  const tasks: Task[] = [];
  for (const r of rawTasks.slice(0, MAX_TASKS)) {
    const t = sanitizeTask(r, stamp);
    if (t) tasks.push(t);
    else skipped++;
  }
  const projects: Project[] = [];
  for (const r of rawProjects.slice(0, MAX_PROJECTS)) {
    const p = sanitizeProject(r, stamp);
    if (p) projects.push(p);
    else skipped++;
  }

  const settings = isObj(data.settings) ? sanitizeSettings(data.settings as Partial<Settings>) : null;
  if (settings && !iso((data.settings as Record<string, unknown>).updatedAt)) settings.updatedAt = new Date(0).toISOString();

  return { ok: true, tasks, projects, settings, exportedAt: iso(data.exportedAt), skipped };
}

/** One-line summary for the toast shown after a restore. */
export function describeImport(r: { tasksChanged: number; projectsChanged: number; tasksTotal: number }): string {
  if (r.tasksTotal === 0 && r.projectsChanged === 0) return 'That backup is empty.';
  if (r.tasksChanged === 0 && r.projectsChanged === 0) return 'Everything in that backup was already on this device.';
  const t = `${r.tasksChanged} task${r.tasksChanged === 1 ? '' : 's'}`;
  const p = r.projectsChanged > 0 ? ` and ${r.projectsChanged} project${r.projectsChanged === 1 ? '' : 's'}` : '';
  return `Restored ${t}${p}.`;
}
