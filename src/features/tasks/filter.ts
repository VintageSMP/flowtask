import { endOfDay, isSameDay, parseISO, startOfDay } from '@/lib/dates';
import type { Priority, Task } from '@/types';

export type TaskFilter = 'open' | 'today' | 'upcoming' | 'overdue' | 'done';

export const FILTER_LABEL: Record<TaskFilter, string> = {
  open: 'Open',
  today: 'Today',
  upcoming: 'Upcoming',
  overdue: 'Overdue',
  done: 'Done',
};

export interface TaskQuery {
  filter: TaskFilter;
  /** Free text, matched against title, notes, category and subtasks. */
  search: string;
  /** undefined = any project, null = tasks without a project. */
  projectId?: string | null;
}

const PRIORITY_RANK: Record<Priority, number> = { urgent: 0, high: 1, medium: 2, low: 3 };

function matchesFilter(t: Task, filter: TaskFilter, now: Date): boolean {
  const due = parseISO(t.dueAt);
  const start = parseISO(t.scheduledStart);
  switch (filter) {
    case 'done':
      return !!t.completedAt;
    case 'open':
      return !t.completedAt;
    case 'overdue':
      return !t.completedAt && !!due && due.getTime() < now.getTime();
    case 'today':
      return !t.completedAt && ((!!due && (isSameDay(due, now) || due.getTime() < startOfDay(now).getTime())) || (!!start && isSameDay(start, now)));
    case 'upcoming': {
      const from = endOfDay(now).getTime();
      return !t.completedAt && ((!!due && due.getTime() > from) || (!!start && start.getTime() > from));
    }
  }
}

export function matchesSearch(t: Task, search: string): boolean {
  const q = search.trim().toLowerCase();
  if (!q) return true;
  return q.split(/\s+/).every((word) => {
    const hay = `${t.title}\n${t.notes}\n${t.category ?? ''}\n${t.subtasks.map((s) => s.title).join('\n')}`.toLowerCase();
    return hay.includes(word);
  });
}

/** Sort key: when it matters. Open tasks by (deadline, planned start), then priority; done tasks newest first. */
function when(t: Task): number {
  const due = parseISO(t.dueAt)?.getTime();
  const start = parseISO(t.scheduledStart)?.getTime();
  const times = [due, start].filter((x): x is number => x !== undefined);
  return times.length ? Math.min(...times) : Number.MAX_SAFE_INTEGER;
}

export function sortTasks(tasks: Task[], filter: TaskFilter): Task[] {
  const copy = [...tasks];
  if (filter === 'done') {
    return copy.sort((a, b) => (b.completedAt ?? '').localeCompare(a.completedAt ?? ''));
  }
  return copy.sort((a, b) => {
    const w = when(a) - when(b);
    if (w !== 0 && Math.abs(w) > 0) return w < 0 ? -1 : 1;
    const p = PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
    if (p !== 0) return p;
    return a.createdAt.localeCompare(b.createdAt);
  });
}

export function queryTasks(tasks: Task[], q: TaskQuery, now: Date): Task[] {
  const out = tasks.filter(
    (t) =>
      !t.deletedAt &&
      matchesFilter(t, q.filter, now) &&
      matchesSearch(t, q.search) &&
      (q.projectId === undefined || t.projectId === q.projectId),
  );
  return sortTasks(out, q.filter);
}

export function filterCounts(tasks: Task[], now: Date): Record<TaskFilter, number> {
  const live = tasks.filter((t) => !t.deletedAt);
  const count = (f: TaskFilter) => live.filter((t) => matchesFilter(t, f, now)).length;
  return { open: count('open'), today: count('today'), upcoming: count('upcoming'), overdue: count('overdue'), done: count('done') };
}

