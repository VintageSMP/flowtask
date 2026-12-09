import { addDays, formatTime, parseISO, startOfDay, atMinutes, MIN } from '@/lib/dates';
import type { NotificationPrefs, Task } from '@/types';

/**
 * Decides WHICH notifications should exist. Pure: no Expo imports, fully unit-tested.
 * `scheduler.ts` then makes the OS match this list (cancel everything, schedule these).
 *
 * The OS limits an app to 64 pending local notifications on iOS, so the plan is capped and
 * always keeps the soonest ones. It is rebuilt whenever tasks or preferences change.
 */

export const MAX_PENDING = 60;
export const DAILY_PLAN_DAYS = 7;

export type PlannedKind = 'task' | 'deadline' | 'daily';

export interface PlannedNotification {
  /** Stable key so identical plans can be detected and re-scheduling skipped. */
  key: string;
  kind: PlannedKind;
  at: Date;
  title: string;
  body: string;
  taskId?: string;
}

interface Input {
  tasks: Task[];
  prefs: NotificationPrefs;
  now: Date;
  /** Days that count as working days, for the daily summary. */
  workDays: number[];
}

function leadLabel(min: number): string {
  if (min <= 0) return 'now';
  if (min < 60) return `in ${min} min`;
  if (min % 1440 === 0) return `in ${min / 1440} ${min === 1440 ? 'day' : 'days'}`;
  if (min % 60 === 0) return `in ${min / 60} ${min === 60 ? 'hour' : 'hours'}`;
  return `in ${Math.floor(min / 60)}h ${min % 60}m`;
}

export function buildNotificationPlan({ tasks, prefs, now, workDays }: Input): PlannedNotification[] {
  const out: PlannedNotification[] = [];
  const nowMs = now.getTime();

  for (const t of tasks) {
    if (t.deletedAt || t.completedAt) continue;

    // 1) Task reminder: before the planned start, or before the deadline if there is no slot.
    if (prefs.taskReminders && t.reminderMin !== null) {
      const start = parseISO(t.scheduledStart);
      const anchor = start ?? parseISO(t.dueAt);
      if (anchor) {
        const at = new Date(anchor.getTime() - t.reminderMin * MIN);
        if (at.getTime() > nowMs) {
          out.push({
            key: `task:${t.id}:${at.getTime()}`,
            kind: 'task',
            at,
            title: t.title,
            body: start ? `Starts ${leadLabel(t.reminderMin)} at ${formatTime(start)}` : `Due ${leadLabel(t.reminderMin)}`,
            taskId: t.id,
          });
        }
      }
    }

    // 2) Deadline reminder: a fixed lead time before the due date.
    if (prefs.deadlineReminders) {
      const due = parseISO(t.dueAt);
      if (due) {
        const at = new Date(due.getTime() - prefs.deadlineLeadMin * MIN);
        const sameAsTaskReminder = out.some((n) => n.kind === 'task' && n.taskId === t.id && n.at.getTime() === at.getTime());
        if (at.getTime() > nowMs && !sameAsTaskReminder) {
          out.push({
            key: `deadline:${t.id}:${at.getTime()}`,
            kind: 'deadline',
            at,
            title: `Deadline ${leadLabel(prefs.deadlineLeadMin)}`,
            body: t.title,
            taskId: t.id,
          });
        }
      }
    }
  }

  // 3) Daily plan: one per upcoming working day, summarising that day's tasks.
  if (prefs.dailyPlan) {
    const today = startOfDay(now);
    for (let i = 0; i < DAILY_PLAN_DAYS; i++) {
      const day = addDays(today, i);
      if (!workDays.includes(day.getDay())) continue;
      const at = atMinutes(day, prefs.dailyPlanTimeMin);
      if (at.getTime() <= nowMs) continue;
      const dayStart = day.getTime();
      const dayEnd = addDays(day, 1).getTime();
      const todays = tasks.filter((t) => {
        if (t.deletedAt || t.completedAt) return false;
        const s = parseISO(t.scheduledStart)?.getTime();
        const d = parseISO(t.dueAt)?.getTime();
        return (s !== undefined && s >= dayStart && s < dayEnd) || (d !== undefined && d >= dayStart && d < dayEnd);
      });
      out.push({
        key: `daily:${dayStart}:${todays.length}`,
        kind: 'daily',
        at,
        title: i === 0 ? 'Your plan for today' : 'Your plan for the day',
        body:
          todays.length === 0
            ? 'Nothing is scheduled yet. Open FlowTask to plan your day.'
            : `${todays.length} ${todays.length === 1 ? 'task' : 'tasks'} on your plate. ${todays[0].title}${todays.length > 1 ? ` and ${todays.length - 1} more` : ''}.`,
      });
    }
  }

  return out.sort((a, b) => a.at.getTime() - b.at.getTime()).slice(0, MAX_PENDING);
}

/** Identity of a plan; equal signatures mean the OS schedule is already correct. */
export function planSignature(plan: PlannedNotification[]): string {
  return plan.map((n) => `${n.key}|${n.title}|${n.body}`).join('\n');
}
