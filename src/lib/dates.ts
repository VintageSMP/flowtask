/**
 * Small date helpers. Everything works in the device's local time zone, which is
 * what a person means by "today", "9am" or "Monday".
 */

export const MIN = 60_000;
export const HOUR = 60 * MIN;
export const DAY = 24 * HOUR;

export function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

export function endOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);
}

/** Calendar-day arithmetic (DST safe: uses the date fields, not milliseconds). */
export function addDays(d: Date, n: number): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, d.getHours(), d.getMinutes(), d.getSeconds(), d.getMilliseconds());
}

export function daysInMonth(year: number, month: number): number {
  return new Date(year, month + 1, 0).getDate();
}

/** Adds months and clamps the day (Jan 31 + 1 month = Feb 28/29). Keeps the time of day. */
export function addMonths(d: Date, n: number): Date {
  const total = d.getMonth() + n;
  const year = d.getFullYear() + Math.floor(total / 12);
  const month = ((total % 12) + 12) % 12;
  const day = Math.min(d.getDate(), daysInMonth(year, month));
  return new Date(year, month, day, d.getHours(), d.getMinutes(), d.getSeconds(), d.getMilliseconds());
}

export function startOfMonth(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), 1);
}

/** weekStart: 0 = Sunday, 1 = Monday. */
export function startOfWeek(d: Date, weekStart: 0 | 1 = 1): Date {
  const diff = (d.getDay() - weekStart + 7) % 7;
  return startOfDay(addDays(d, -diff));
}

export function isSameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

/** Whole calendar days from a to b (b later = positive). */
export function diffDays(a: Date, b: Date): number {
  const ua = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
  const ub = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
  return Math.round((ub - ua) / DAY);
}

export function minutesOfDay(d: Date): number {
  return d.getHours() * 60 + d.getMinutes();
}

/** Same calendar day as `d`, at `min` minutes after midnight. */
export function atMinutes(d: Date, min: number): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), Math.floor(min / 60), min % 60, 0, 0);
}

export function roundUpToMinutes(d: Date, step: number): Date {
  const ms = step * MIN;
  return new Date(Math.ceil(d.getTime() / ms) * ms);
}

export function parseISO(s: string | null | undefined): Date | null {
  if (!s) return null;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function toISO(d: Date): string {
  return d.toISOString();
}

export function overlaps(aStart: Date, aEnd: Date, bStart: Date, bEnd: Date): boolean {
  return aStart.getTime() < bEnd.getTime() && bStart.getTime() < aEnd.getTime();
}

/** "09:30" style, honouring the device's 12/24h preference. */
export function formatTime(d: Date): string {
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function formatMinutesOfDay(min: number): string {
  return formatTime(atMinutes(new Date(2000, 0, 1), min));
}

export function formatShortDate(d: Date): string {
  return d.toLocaleDateString([], { day: 'numeric', month: 'short' });
}

export function formatWeekday(d: Date, style: 'short' | 'long' = 'short'): string {
  return d.toLocaleDateString([], { weekday: style });
}

export function formatMonthYear(d: Date): string {
  return d.toLocaleDateString([], { month: 'long', year: 'numeric' });
}

export function formatLongDate(d: Date): string {
  return d.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' });
}

/** "Today", "Tomorrow", "Yesterday", otherwise a short date. */
export function relativeDay(d: Date, now: Date = new Date()): string {
  const n = diffDays(now, d);
  if (n === 0) return 'Today';
  if (n === 1) return 'Tomorrow';
  if (n === -1) return 'Yesterday';
  if (n > 1 && n < 7) return formatWeekday(d, 'long');
  return formatShortDate(d);
}

export function formatDuration(min: number): string {
  if (min < 60) return `${min}m`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

export function dayKey(d: Date): string {
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}
