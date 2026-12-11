/**
 * Focus timer, as pure functions. Time is stored as an absolute end timestamp (not a counter), so
 * the remaining time stays correct while the app is in the background, closed, or the phone sleeps.
 */

export type TimerStatus = 'running' | 'paused' | 'finished';

export interface TimerState {
  taskId: string;
  /** Title at the time of starting; the UI prefers the live task title. */
  title: string;
  status: TimerStatus;
  /** Full length of the session, including any extensions. */
  totalMs: number;
  /** Epoch ms when the timer ends. Only meaningful while running. */
  endsAt: number | null;
  /** Time left. Authoritative while paused; recomputed from `endsAt` while running. */
  remainingMs: number;
  startedAt: number;
}

export const MINUTE_MS = 60_000;
export const MIN_MINUTES = 1;
export const MAX_MINUTES = 12 * 60;
export const EXTEND_MINUTES = 5;

const clampMinutes = (m: number) => Math.min(MAX_MINUTES, Math.max(MIN_MINUTES, Math.round(Number.isFinite(m) ? m : MIN_MINUTES)));

export function startTimer(taskId: string, title: string, minutes: number, now: number): TimerState {
  const totalMs = clampMinutes(minutes) * MINUTE_MS;
  return { taskId, title, status: 'running', totalMs, endsAt: now + totalMs, remainingMs: totalMs, startedAt: now };
}

export function remainingMs(t: TimerState, now: number): number {
  if (t.status === 'finished') return 0;
  if (t.status === 'paused') return Math.max(0, t.remainingMs);
  return Math.max(0, (t.endsAt ?? now) - now);
}

/** Moves a running timer whose time is up to `finished`. Returns the same object when nothing changed. */
export function settle(t: TimerState, now: number): TimerState {
  if (t.status === 'running' && remainingMs(t, now) === 0) return { ...t, status: 'finished', endsAt: null, remainingMs: 0 };
  return t;
}

export function pauseTimer(t: TimerState, now: number): TimerState {
  if (t.status !== 'running') return t;
  const left = remainingMs(t, now);
  if (left === 0) return settle(t, now);
  return { ...t, status: 'paused', endsAt: null, remainingMs: left };
}

export function resumeTimer(t: TimerState, now: number): TimerState {
  if (t.status !== 'paused') return t;
  return { ...t, status: 'running', endsAt: now + t.remainingMs };
}

/** Adds time. On a finished timer this starts a fresh stretch of `minutes`. */
export function extendTimer(t: TimerState, minutes: number, now: number): TimerState {
  const add = clampMinutes(minutes) * MINUTE_MS;
  const maxMs = MAX_MINUTES * MINUTE_MS;
  if (t.status === 'finished') return { ...t, status: 'running', totalMs: add, endsAt: now + add, remainingMs: add };
  const left = remainingMs(t, now);
  const grow = Math.min(add, Math.max(0, maxMs - t.totalMs));
  if (t.status === 'paused') return { ...t, totalMs: t.totalMs + grow, remainingMs: left + grow };
  return { ...t, totalMs: t.totalMs + grow, endsAt: (t.endsAt ?? now) + grow, remainingMs: left + grow };
}

/** 0 at the start, 1 when time is up. */
export function progress(t: TimerState, now: number): number {
  if (t.totalMs <= 0) return 1;
  return Math.min(1, Math.max(0, 1 - remainingMs(t, now) / t.totalMs));
}

/** "24:05", or "1:30:00" from an hour up. Rounds up so a fresh 30 minute timer reads 30:00, not 29:59. */
export function formatClock(ms: number): string {
  const secs = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = secs % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

/** Validates a state read back from storage, so a damaged value can never crash the app. */
export function sanitizeTimer(raw: unknown): TimerState | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const status = r.status === 'running' || r.status === 'paused' || r.status === 'finished' ? r.status : null;
  const totalMs = num(r.totalMs);
  const startedAt = num(r.startedAt);
  if (typeof r.taskId !== 'string' || !r.taskId || !status || totalMs === null || totalMs <= 0 || startedAt === null) return null;
  const maxMs = MAX_MINUTES * MINUTE_MS;
  const base = {
    taskId: r.taskId.slice(0, 100),
    title: typeof r.title === 'string' ? r.title.slice(0, 500) : '',
    totalMs: Math.min(totalMs, maxMs),
    startedAt,
  };
  if (status === 'finished') return { ...base, status, endsAt: null, remainingMs: 0 };
  if (status === 'paused') return { ...base, status, endsAt: null, remainingMs: Math.min(Math.max(0, num(r.remainingMs) ?? 0), maxMs) };
  const endsAt = num(r.endsAt);
  if (endsAt === null) return null;
  return { ...base, status, endsAt, remainingMs: Math.max(0, num(r.remainingMs) ?? 0) };
}
