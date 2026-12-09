import {
  MIN,
  addDays,
  atMinutes,
  overlaps,
  parseISO,
  roundUpToMinutes,
  startOfDay,
} from '@/lib/dates';
import type { Priority, Task } from '@/types';

/**
 * Smart Planner engine. Pure and deterministic: same input, same plan.
 *
 * What it does
 *  1. Builds the free time inside the user's working hours/days, starting from "now".
 *  2. Removes time already taken by pinned (manually timed) tasks, so it never double-books.
 *  3. Orders the open tasks by urgency (priority + deadline pressure) and places each one in
 *     the earliest free slot that fits its estimated duration.
 *  4. Flags tasks that cannot meet their deadline.
 *
 * Basic mode (free): 3-day horizon, urgency ordering.
 * Advanced mode (Pro): 14-day horizon, buffers between tasks, and it also tries a strict
 *   earliest-deadline-first ordering and keeps whichever plan misses fewer deadlines.
 */

export interface PlannerSettings {
  workStartMin: number;
  workEndMin: number;
  /** 0 = Sunday ... 6 = Saturday. */
  workDays: number[];
  bufferMin: number;
}

export type PlanMode = 'basic' | 'advanced';

export interface PlanOptions {
  now: Date;
  mode: PlanMode;
  /**
   * true  = only plan tasks that have no future slot (new, or whose slot is already past);
   *         tasks still waiting in a future slot stay where they are.
   * false = re-plan every open, non-pinned task from scratch.
   */
  keepFuture?: boolean;
  /** When set, only these tasks are planned; every other task's slot is left alone. */
  onlyTaskIds?: Set<string>;
}

export interface Placement {
  taskId: string;
  start: Date;
  end: Date;
  /** Ends after the deadline: no earlier slot was available. */
  late: boolean;
}

export type UnplacedReason = 'too-long' | 'no-capacity';

export interface PlanResult {
  placements: Placement[];
  unplaced: { taskId: string; reason: UnplacedReason }[];
  /** Late or finishing within an hour of the deadline (advanced mode only). */
  atRisk: string[];
}

interface Interval {
  start: number;
  end: number;
}

const SLOT_STEP_MIN = 5;
const PRIORITY_WEIGHT: Record<Priority, number> = { low: 1, medium: 2, high: 3, urgent: 4 };

/** How many working days ahead each mode plans. */
export const HORIZON_DAYS: Record<PlanMode, number> = { basic: 3, advanced: 14 };

export function isOpen(t: Task): boolean {
  return !t.completedAt && !t.deletedAt;
}

/** Duration the planner reserves: at least 5 minutes, rounded up to the 5-minute grid. */
export function planDuration(estimateMin: number): number {
  const m = Number.isFinite(estimateMin) ? Math.max(SLOT_STEP_MIN, estimateMin) : 30;
  return Math.ceil(m / SLOT_STEP_MIN) * SLOT_STEP_MIN;
}

/** How pressing a task is. Higher = schedule sooner. */
export function urgencyScore(task: Task, now: Date): number {
  const priority = PRIORITY_WEIGHT[task.priority] * 20;
  const due = parseISO(task.dueAt);
  let deadline = 0;
  if (due) {
    const hours = (due.getTime() - now.getTime()) / (60 * MIN);
    if (hours < 0) deadline = 120;
    else if (hours <= 24) deadline = 80;
    else if (hours <= 48) deadline = 60;
    else if (hours <= 24 * 7) deadline = Math.max(15, 45 - (hours / 24) * 4);
    else deadline = 10;
  }
  return priority + deadline;
}

function compareByUrgency(now: Date) {
  return (a: Task, b: Task): number => {
    const diff = urgencyScore(b, now) - urgencyScore(a, now);
    if (diff !== 0) return diff;
    return tieBreak(a, b);
  };
}

function compareByDeadline(a: Task, b: Task): number {
  const da = parseISO(a.dueAt)?.getTime() ?? Infinity;
  const db = parseISO(b.dueAt)?.getTime() ?? Infinity;
  if (da !== db) return da < db ? -1 : 1;
  const pw = PRIORITY_WEIGHT[b.priority] - PRIORITY_WEIGHT[a.priority];
  if (pw !== 0) return pw;
  return tieBreak(a, b);
}

function tieBreak(a: Task, b: Task): number {
  const da = parseISO(a.dueAt)?.getTime() ?? Infinity;
  const db = parseISO(b.dueAt)?.getTime() ?? Infinity;
  if (da !== db) return da < db ? -1 : 1;
  if (a.estimateMin !== b.estimateMin) return a.estimateMin - b.estimateMin;
  if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

function mergeIntervals(list: Interval[]): Interval[] {
  const sorted = [...list].sort((a, b) => a.start - b.start);
  const out: Interval[] = [];
  for (const iv of sorted) {
    const last = out[out.length - 1];
    if (last && iv.start <= last.end) last.end = Math.max(last.end, iv.end);
    else out.push({ ...iv });
  }
  return out;
}

function subtract(window: Interval, busy: Interval[]): Interval[] {
  const free: Interval[] = [];
  let cursor = window.start;
  for (const b of busy) {
    if (b.end <= cursor) continue;
    if (b.start >= window.end) break;
    if (b.start > cursor) free.push({ start: cursor, end: Math.min(b.start, window.end) });
    cursor = Math.max(cursor, b.end);
    if (cursor >= window.end) break;
  }
  if (cursor < window.end) free.push({ start: cursor, end: window.end });
  return free;
}

/**
 * Working-hour windows for the next `workingDays` working days that still have time left,
 * with "now" already trimmed off. Weekends and days off do not use up the horizon, so
 * planning from a Friday evening still reaches Monday.
 */
export function workWindows(settings: PlannerSettings, now: Date, workingDays: number): Interval[] {
  const out: Interval[] = [];
  if (settings.workDays.length === 0) return out;
  const nowMs = roundUpToMinutes(now, SLOT_STEP_MIN).getTime();
  const today = startOfDay(now);
  for (let i = 0; i < 366 && out.length < workingDays; i++) {
    const day = addDays(today, i);
    if (!settings.workDays.includes(day.getDay())) continue;
    const start = atMinutes(day, settings.workStartMin).getTime();
    const end = atMinutes(day, settings.workEndMin).getTime();
    if (end <= start) continue;
    const s = Math.max(start, nowMs);
    if (s < end) out.push({ start: s, end });
  }
  return out;
}

function fixedBusy(tasks: Task[], now: Date, keepFuture: boolean, planning?: Set<string>): Interval[] {
  const busy: Interval[] = [];
  for (const t of tasks) {
    if (!isOpen(t)) continue;
    if (planning?.has(t.id)) continue; // being re-planned: its old slot is free again
    const s = parseISO(t.scheduledStart);
    const e = parseISO(t.scheduledEnd);
    if (!s || !e || e.getTime() <= s.getTime()) continue;
    const isFixed = t.pinned || (keepFuture && s.getTime() >= now.getTime());
    if (isFixed && e.getTime() > now.getTime()) busy.push({ start: s.getTime(), end: e.getTime() });
  }
  return mergeIntervals(busy);
}

interface Attempt {
  result: PlanResult;
  lateWeight: number;
  lateMinutes: number;
}

function place(order: Task[], free: Interval[], bufferMin: number): Attempt {
  const slots = free.map((f) => ({ ...f }));
  const placements: Placement[] = [];
  const unplaced: PlanResult['unplaced'] = [];
  const atRisk: string[] = [];
  const longest = slots.reduce((m, s) => Math.max(m, s.end - s.start), 0);
  let lateWeight = 0;
  let lateMinutes = 0;

  for (const task of order) {
    const dur = planDuration(task.estimateMin) * MIN;
    const idx = slots.findIndex((s) => s.end - s.start >= dur);
    if (idx === -1) {
      unplaced.push({ taskId: task.id, reason: dur > longest ? 'too-long' : 'no-capacity' });
      continue;
    }
    const slot = slots[idx];
    const start = slot.start;
    const end = start + dur;
    const due = parseISO(task.dueAt)?.getTime();
    const late = due !== undefined && end > due;
    if (late) {
      lateWeight += PRIORITY_WEIGHT[task.priority];
      lateMinutes += Math.round((end - (due as number)) / MIN);
    }
    if (late || (due !== undefined && due - end < 60 * MIN)) atRisk.push(task.id);
    placements.push({ taskId: task.id, start: new Date(start), end: new Date(end), late });
    slot.start = Math.min(slot.end, end + bufferMin * MIN);
    if (slot.end - slot.start <= 0) slots.splice(idx, 1);
  }
  return { result: { placements, unplaced, atRisk }, lateWeight, lateMinutes };
}

export function planTasks(tasks: Task[], settings: PlannerSettings, options: PlanOptions): PlanResult {
  const { now, mode } = options;
  const keepFuture = options.keepFuture ?? false;
  const horizon = HORIZON_DAYS[mode];
  const buffer = mode === 'advanced' ? Math.max(0, settings.bufferMin) : 0;

  const only = options.onlyTaskIds;
  // When planning a subset, every other future slot is fixed busy time.
  const busy = fixedBusy(tasks, now, keepFuture || !!only, only);
  const free = workWindows(settings, now, horizon).flatMap((w) => subtract(w, busy));

  const candidates = tasks.filter((t) => {
    if (!isOpen(t) || t.pinned) return false;
    if (only && !only.has(t.id)) return false;
    if (keepFuture) {
      const s = parseISO(t.scheduledStart);
      if (s && s.getTime() >= now.getTime()) return false; // already holds a future slot
    }
    return true;
  });

  const byUrgency = place([...candidates].sort(compareByUrgency(now)), free, buffer);
  if (mode === 'basic') return byUrgency.result;

  const byDeadline = place([...candidates].sort(compareByDeadline), free, buffer);
  const better =
    byDeadline.lateWeight < byUrgency.lateWeight ||
    (byDeadline.lateWeight === byUrgency.lateWeight && byDeadline.lateMinutes < byUrgency.lateMinutes) ||
    (byDeadline.lateWeight === byUrgency.lateWeight &&
      byDeadline.lateMinutes === byUrgency.lateMinutes &&
      byDeadline.result.unplaced.length < byUrgency.result.unplaced.length);
  return (better ? byDeadline : byUrgency).result;
}

/** Open tasks whose planned slot is already over. */
export function findMissedTasks(tasks: Task[], now: Date): Task[] {
  return tasks.filter((t) => {
    if (!isOpen(t)) return false;
    const e = parseISO(t.scheduledEnd);
    return !!e && e.getTime() <= now.getTime();
  });
}

/**
 * Suggests fresh slots for tasks that missed theirs, leaving everything still planned for
 * the future untouched. Pinned tasks are never moved (the user chose those times).
 */
export function suggestReschedule(tasks: Task[], settings: PlannerSettings, now: Date, mode: PlanMode): PlanResult {
  const missedIds = new Set(findMissedTasks(tasks, now).filter((t) => !t.pinned).map((t) => t.id));
  return planTasks(tasks, settings, { now, mode, keepFuture: true, onlyTaskIds: missedIds });
}

/** Pairs of open tasks with overlapping scheduled slots (used to warn about manual double-booking). */
export function findConflicts(tasks: Task[]): [Task, Task][] {
  const scheduled = tasks
    .filter((t) => isOpen(t) && t.scheduledStart && t.scheduledEnd)
    .map((t) => ({ t, s: parseISO(t.scheduledStart) as Date, e: parseISO(t.scheduledEnd) as Date }))
    .filter((x) => x.s && x.e)
    .sort((a, b) => a.s.getTime() - b.s.getTime());
  const out: [Task, Task][] = [];
  for (let i = 0; i < scheduled.length; i++) {
    for (let j = i + 1; j < scheduled.length; j++) {
      if (scheduled[j].s.getTime() >= scheduled[i].e.getTime()) break;
      if (overlaps(scheduled[i].s, scheduled[i].e, scheduled[j].s, scheduled[j].e)) out.push([scheduled[i].t, scheduled[j].t]);
    }
  }
  return out;
}

/** Open tasks overlapping the given interval, ignoring `exceptId`. */
export function conflictsWith(tasks: Task[], start: Date, end: Date, exceptId?: string): Task[] {
  return tasks.filter((t) => {
    if (!isOpen(t) || t.id === exceptId) return false;
    const s = parseISO(t.scheduledStart);
    const e = parseISO(t.scheduledEnd);
    return !!s && !!e && overlaps(start, end, s, e);
  });
}
