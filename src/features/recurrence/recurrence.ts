import { addDays, addMonths, diffDays, startOfWeek } from '@/lib/dates';
import type { Recurrence } from '@/types';

/**
 * Returns the next occurrence strictly after `from`, keeping its time of day,
 * or null when the rule has ended (`until`).
 *
 *  - daily:   every `interval` days
 *  - weekly:  without `weekdays` -> every `interval` weeks on the same weekday.
 *             with `weekdays` -> the next listed weekday, where "every N weeks" is
 *             counted in calendar weeks (Mon-based) starting from `from`'s week.
 *  - monthly: every `interval` months; the day is clamped (Jan 31 -> Feb 28).
 */
export function nextOccurrence(from: Date, rule: Recurrence): Date | null {
  const interval = Math.max(1, Math.floor(rule.interval || 1));
  let next: Date;

  switch (rule.freq) {
    case 'daily':
      next = addDays(from, interval);
      break;
    case 'weekly': {
      const days = Array.from(new Set((rule.weekdays ?? []).filter((d) => d >= 0 && d <= 6))).sort();
      if (days.length === 0) {
        next = addDays(from, 7 * interval);
        break;
      }
      const baseWeek = startOfWeek(from, 1);
      let found: Date | null = null;
      // Search far enough to cover `interval` weeks plus a full week.
      for (let i = 1; i <= 7 * (interval + 1); i++) {
        const cand = addDays(from, i);
        if (!days.includes(cand.getDay())) continue;
        const weeksApart = Math.floor(diffDays(baseWeek, startOfWeek(cand, 1)) / 7);
        if (weeksApart % interval === 0) {
          found = cand;
          break;
        }
      }
      next = found ?? addDays(from, 7 * interval);
      break;
    }
    case 'monthly':
      next = addMonths(from, interval);
      break;
    default:
      return null;
  }

  if (rule.until) {
    const until = new Date(rule.until);
    if (!Number.isNaN(until.getTime()) && next.getTime() > until.getTime()) return null;
  }
  return next;
}

export function describeRecurrence(rule: Recurrence | null): string {
  if (!rule) return 'Does not repeat';
  const n = Math.max(1, rule.interval || 1);
  const unit = { daily: 'day', weekly: 'week', monthly: 'month' }[rule.freq];
  const base = n === 1 ? `Every ${unit}` : `Every ${n} ${unit}s`;
  if (rule.freq === 'weekly' && rule.weekdays && rule.weekdays.length > 0) {
    const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    return `${base} on ${[...rule.weekdays].sort().map((d) => names[d]).join(', ')}`;
  }
  return base;
}
