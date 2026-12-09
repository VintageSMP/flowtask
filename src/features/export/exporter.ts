import type { Project, Settings, Task } from '@/types';

/** Builds export files. Pure, so the exact bytes the user receives are unit-tested. */

export interface ExportBundle {
  app: 'FlowTask';
  version: 1;
  exportedAt: string;
  tasks: Task[];
  projects: Project[];
  settings: Settings;
}

/** Local-only bookkeeping must not leak into exports. */
function clean<T extends { dirty?: boolean }>(row: T): Omit<T, 'dirty'> {
  const { dirty: _dirty, ...rest } = row;
  void _dirty;
  return rest;
}

export function buildExportBundle(tasks: Task[], projects: Project[], settings: Settings, now: Date): ExportBundle {
  return {
    app: 'FlowTask',
    version: 1,
    exportedAt: now.toISOString(),
    tasks: tasks.filter((t) => !t.deletedAt).map((t) => clean(t) as Task),
    projects: projects.filter((p) => !p.deletedAt).map((p) => clean(p) as Project),
    settings,
  };
}

export function toJSON(bundle: ExportBundle): string {
  return JSON.stringify(bundle, null, 2);
}

/**
 * RFC 4180 CSV. Also neutralises spreadsheet formula injection: a cell starting with
 * = + - @ (or tab / CR) is prefixed with an apostrophe so Excel/Sheets show it as text
 * instead of executing it.
 */
export function csvCell(value: unknown): string {
  let s = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export const CSV_COLUMNS = [
  'title',
  'status',
  'priority',
  'project',
  'category',
  'due',
  'scheduled_start',
  'scheduled_end',
  'estimate_min',
  'reminder_min',
  'repeats',
  'subtasks_done',
  'subtasks_total',
  'completed_at',
  'notes',
  'created_at',
] as const;

export function toCSV(tasks: Task[], projects: Project[]): string {
  const names = new Map(projects.map((p) => [p.id, p.name]));
  const rows = tasks
    .filter((t) => !t.deletedAt)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .map((t) =>
      [
        t.title,
        t.completedAt ? 'done' : 'open',
        t.priority,
        t.projectId ? (names.get(t.projectId) ?? '') : '',
        t.category ?? '',
        t.dueAt ?? '',
        t.scheduledStart ?? '',
        t.scheduledEnd ?? '',
        t.estimateMin,
        t.reminderMin ?? '',
        t.recurrence ? `${t.recurrence.freq}/${t.recurrence.interval}` : '',
        t.subtasks.filter((s) => s.done).length,
        t.subtasks.length,
        t.completedAt ?? '',
        t.notes,
        t.createdAt,
      ]
        .map(csvCell)
        .join(','),
    );
  // BOM so Excel opens UTF-8 (accents, €, emoji) correctly; CRLF per RFC 4180.
  return '﻿' + [CSV_COLUMNS.join(','), ...rows].join('\r\n') + '\r\n';
}

export function exportFileName(kind: 'json' | 'csv', now: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `flowtask-export-${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}.${kind}`;
}
