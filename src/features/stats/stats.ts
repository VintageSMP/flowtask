import { addDays, dayKey, endOfDay, isSameDay, parseISO, startOfDay, startOfWeek } from '@/lib/dates';
import type { Priority, Project, Task } from '@/types';

/** Live (not deleted) tasks only. */
export function liveTasks(tasks: Task[]): Task[] {
  return tasks.filter((t) => !t.deletedAt);
}

export function completionDate(t: Task): Date | null {
  return parseISO(t.completedAt);
}

export interface DayBucket {
  date: Date;
  key: string;
  completed: number;
  minutes: number;
}

/** One bucket per day for the `days` days ending on `now`'s day (oldest first). */
export function dailyBuckets(tasks: Task[], days: number, now: Date): DayBucket[] {
  const today = startOfDay(now);
  const buckets: DayBucket[] = [];
  const index = new Map<string, DayBucket>();
  for (let i = days - 1; i >= 0; i--) {
    const date = addDays(today, -i);
    const b: DayBucket = { date, key: dayKey(date), completed: 0, minutes: 0 };
    buckets.push(b);
    index.set(b.key, b);
  }
  for (const t of liveTasks(tasks)) {
    const c = completionDate(t);
    if (!c) continue;
    const b = index.get(dayKey(c));
    if (b) {
      b.completed += 1;
      b.minutes += t.estimateMin;
    }
  }
  return buckets;
}

export interface WeekBucket {
  start: Date;
  completed: number;
  minutes: number;
}

/** One bucket per calendar week for the `weeks` weeks ending with the week that contains `now` (oldest first). */
export function weeklyBuckets(tasks: Task[], weeks: number, now: Date, weekStart: 0 | 1 = 1): WeekBucket[] {
  const thisWeek = startOfWeek(now, weekStart);
  const buckets: WeekBucket[] = [];
  for (let i = weeks - 1; i >= 0; i--) buckets.push({ start: addDays(thisWeek, -7 * i), completed: 0, minutes: 0 });
  const first = buckets[0].start.getTime();
  const lastEnd = addDays(thisWeek, 7).getTime();
  for (const t of liveTasks(tasks)) {
    const c = completionDate(t);
    if (!c) continue;
    const ms = c.getTime();
    if (ms < first || ms >= lastEnd) continue;
    // Calendar arithmetic, not ms / 7 days: stays correct across DST changes.
    let idx = buckets.length - 1;
    while (idx > 0 && ms < buckets[idx].start.getTime()) idx--;
    buckets[idx].completed += 1;
    buckets[idx].minutes += t.estimateMin;
  }
  return buckets;
}

export interface TodaySummary {
  /** Tasks that belong to today: due, scheduled, or overdue and still open, plus done today. */
  open: Task[];
  done: Task[];
  overdue: Task[];
  total: number;
  /** 0-100 */
  percent: number;
  plannedMinutes: number;
}

export function todaySummary(tasks: Task[], now: Date): TodaySummary {
  const live = liveTasks(tasks);
  const open: Task[] = [];
  const done: Task[] = [];
  const overdue: Task[] = [];
  const sod = startOfDay(now).getTime();

  for (const t of live) {
    if (t.completedAt) {
      const c = completionDate(t);
      if (c && isSameDay(c, now)) done.push(t);
      continue;
    }
    const due = parseISO(t.dueAt);
    const sched = parseISO(t.scheduledStart);
    const isOverdue = !!due && due.getTime() < sod;
    const dueToday = !!due && isSameDay(due, now);
    const schedToday = !!sched && isSameDay(sched, now);
    if (isOverdue) overdue.push(t);
    if (isOverdue || dueToday || schedToday) open.push(t);
  }
  const total = open.length + done.length;
  return {
    open,
    done,
    overdue,
    total,
    percent: total === 0 ? 0 : Math.round((done.length / total) * 100),
    plannedMinutes: open.reduce((s, t) => s + t.estimateMin, 0),
  };
}

/** Open tasks with a deadline in the next `days` days (excluding overdue), soonest first. */
export function upcomingDeadlines(tasks: Task[], now: Date, days = 7): Task[] {
  const end = endOfDay(addDays(now, days)).getTime();
  const from = now.getTime();
  return liveTasks(tasks)
    .filter((t) => {
      if (t.completedAt) return false;
      const due = parseISO(t.dueAt);
      return !!due && due.getTime() >= from && due.getTime() <= end;
    })
    .sort((a, b) => (a.dueAt as string).localeCompare(b.dueAt as string));
}

/** Consecutive days (ending today, or yesterday if nothing is done yet today) with at least one completion. */
export function currentStreak(tasks: Task[], now: Date): number {
  const days = new Set<string>();
  for (const t of liveTasks(tasks)) {
    const c = completionDate(t);
    if (c) days.add(dayKey(c));
  }
  let cursor = startOfDay(now);
  if (!days.has(dayKey(cursor))) cursor = addDays(cursor, -1);
  let streak = 0;
  while (days.has(dayKey(cursor))) {
    streak++;
    cursor = addDays(cursor, -1);
  }
  return streak;
}

export interface RangeStats {
  completed: number;
  /** Tasks that were due in the range and are still open. */
  missed: number;
  /** completed / (completed + missed), 0-100. */
  rate: number;
  focusMinutes: number;
  avgPerDay: number;
}

/**
 * Completion rate definition: among everything that "counted" in the window
 * (completed in it, or due in it but still open), the share that got done.
 */
export function rangeStats(tasks: Task[], days: number, now: Date, offsetDays = 0): RangeStats {
  const end = endOfDay(addDays(now, -offsetDays));
  const start = startOfDay(addDays(end, -(days - 1)));
  let completed = 0;
  let missed = 0;
  let focusMinutes = 0;
  for (const t of liveTasks(tasks)) {
    const c = completionDate(t);
    if (c) {
      if (c >= start && c <= end) {
        completed++;
        focusMinutes += t.estimateMin;
      }
      continue;
    }
    const due = parseISO(t.dueAt);
    if (due && due >= start && due <= end && due.getTime() < now.getTime()) missed++;
  }
  const scope = completed + missed;
  return {
    completed,
    missed,
    rate: scope === 0 ? 0 : Math.round((completed / scope) * 100),
    focusMinutes,
    avgPerDay: Math.round((completed / days) * 10) / 10,
  };
}

/** Change in completed tasks vs the previous equally long window, in percent (null = nothing to compare). */
export function completionTrend(tasks: Task[], days: number, now: Date): number | null {
  const cur = rangeStats(tasks, days, now).completed;
  const prev = rangeStats(tasks, days, now, days).completed;
  if (prev === 0) return cur === 0 ? null : 100;
  return Math.round(((cur - prev) / prev) * 100);
}

/** Moving average over completed counts, same length as the input. */
export function movingAverage(values: number[], window: number): number[] {
  return values.map((_, i) => {
    const from = Math.max(0, i - window + 1);
    const slice = values.slice(from, i + 1);
    return Math.round((slice.reduce((a, b) => a + b, 0) / slice.length) * 10) / 10;
  });
}

export function completedByPriority(tasks: Task[], days: number, now: Date): Record<Priority, number> {
  const start = startOfDay(addDays(now, -(days - 1)));
  const out: Record<Priority, number> = { low: 0, medium: 0, high: 0, urgent: 0 };
  for (const t of liveTasks(tasks)) {
    const c = completionDate(t);
    if (c && c >= start && c <= endOfDay(now)) out[t.priority]++;
  }
  return out;
}

export interface ProjectStat {
  projectId: string | null;
  name: string;
  color: string;
  completed: number;
}

export function completedByProject(tasks: Task[], projects: Project[], days: number, now: Date): ProjectStat[] {
  const start = startOfDay(addDays(now, -(days - 1)));
  const counts = new Map<string | null, number>();
  for (const t of liveTasks(tasks)) {
    const c = completionDate(t);
    if (c && c >= start && c <= endOfDay(now)) counts.set(t.projectId, (counts.get(t.projectId) ?? 0) + 1);
  }
  const byId = new Map(projects.map((p) => [p.id, p]));
  return [...counts.entries()]
    .map(([projectId, completed]) => {
      const p = projectId ? byId.get(projectId) : undefined;
      return { projectId, name: p?.name ?? 'No project', color: p?.color ?? '#64748B', completed };
    })
    .sort((a, b) => b.completed - a.completed);
}

/** Completed tasks per hour of day over the range (index 0-23). */
export function completionsByHour(tasks: Task[], days: number, now: Date): number[] {
  const start = startOfDay(addDays(now, -(days - 1)));
  const hours = new Array<number>(24).fill(0);
  for (const t of liveTasks(tasks)) {
    const c = completionDate(t);
    if (c && c >= start && c <= endOfDay(now)) hours[c.getHours()]++;
  }
  return hours;
}

export function bestHour(tasks: Task[], days: number, now: Date): number | null {
  const hours = completionsByHour(tasks, days, now);
  const max = Math.max(...hours);
  return max === 0 ? null : hours.indexOf(max);
}

export function formatHour(h: number): string {
  return new Date(2000, 0, 1, h).toLocaleTimeString([], { hour: 'numeric' });
}

/** Plain-language insights for the Pro "Productivity insights" card. */
export function buildInsights(tasks: Task[], now: Date, days = 30): string[] {
  const out: string[] = [];
  const stats = rangeStats(tasks, days, now);
  if (stats.completed === 0) return ['Complete a few tasks and your personal insights will appear here.'];

  const hour = bestHour(tasks, days, now);
  if (hour !== null) out.push(`You finish the most tasks around ${formatHour(hour)}. Plan your hardest work then.`);

  const trend = completionTrend(tasks, Math.min(days, 14), now);
  if (trend !== null && trend !== 0) {
    out.push(trend > 0 ? `You completed ${trend}% more tasks than in the previous period.` : `Completions are down ${Math.abs(trend)}% compared to the previous period.`);
  }

  const streak = currentStreak(tasks, now);
  if (streak >= 2) out.push(`${streak}-day streak. Keep it going.`);

  const buckets = dailyBuckets(tasks, days, now);
  const byWeekday = new Array<number>(7).fill(0);
  buckets.forEach((b) => (byWeekday[b.date.getDay()] += b.completed));
  const maxDay = Math.max(...byWeekday);
  if (maxDay > 0) {
    const names = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'];
    out.push(`${names[byWeekday.indexOf(maxDay)]} are your most productive days.`);
  }

  const overdue = todaySummary(tasks, now).overdue.length;
  if (overdue > 0) out.push(`${overdue} overdue ${overdue === 1 ? 'task is' : 'tasks are'} waiting. Reschedule them in the planner.`);

  const avgMin = stats.completed > 0 ? Math.round(stats.focusMinutes / stats.completed) : 0;
  if (avgMin > 0) out.push(`Your average task takes about ${avgMin} minutes.`);
  return out;
}
