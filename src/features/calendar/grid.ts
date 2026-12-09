import { addDays, dayKey, parseISO, startOfDay, startOfMonth, startOfWeek } from '@/lib/dates';
import type { Task } from '@/types';

export type CalendarView = 'day' | 'week' | 'month';

/** 6 rows x 7 columns of dates covering the month (always 42 cells so the grid never jumps in height). */
export function monthGrid(anchor: Date, weekStart: 0 | 1): Date[] {
  const first = startOfMonth(anchor);
  const start = startOfWeek(first, weekStart);
  return Array.from({ length: 42 }, (_, i) => addDays(start, i));
}

export function weekDays(anchor: Date, weekStart: 0 | 1): Date[] {
  const start = startOfWeek(anchor, weekStart);
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}

export interface DayItems {
  /** Tasks with a planned slot starting that day, sorted by start. */
  scheduled: Task[];
  /** Tasks whose deadline falls on that day, sorted by time. */
  deadlines: Task[];
}

/** Groups tasks by local calendar day. A task with both a slot and a deadline appears in both lists on their days. */
export function groupByDay(tasks: Task[]): Map<string, DayItems> {
  const map = new Map<string, DayItems>();
  const get = (k: string) => {
    let v = map.get(k);
    if (!v) map.set(k, (v = { scheduled: [], deadlines: [] }));
    return v;
  };
  for (const t of tasks) {
    if (t.deletedAt) continue;
    const s = parseISO(t.scheduledStart);
    if (s) get(dayKey(s)).scheduled.push(t);
    const d = parseISO(t.dueAt);
    if (d) get(dayKey(d)).deadlines.push(t);
  }
  for (const v of map.values()) {
    v.scheduled.sort((a, b) => (a.scheduledStart as string).localeCompare(b.scheduledStart as string));
    v.deadlines.sort((a, b) => (a.dueAt as string).localeCompare(b.dueAt as string));
  }
  return map;
}

export function itemsFor(map: Map<string, DayItems>, d: Date): DayItems {
  return map.get(dayKey(d)) ?? { scheduled: [], deadlines: [] };
}

export function dayLoad(map: Map<string, DayItems>, d: Date): number {
  const i = itemsFor(map, d);
  return new Set([...i.scheduled, ...i.deadlines].filter((t) => !t.completedAt).map((t) => t.id)).size;
}

export interface Block {
  task: Task;
  /** Minutes from the visible range start. */
  top: number;
  height: number;
  /** Column index and column count for overlapping blocks, so they sit side by side. */
  col: number;
  cols: number;
}

/**
 * Lays out a day's scheduled tasks as blocks. Overlapping tasks are split into side-by-side
 * columns (like any calendar app) instead of being drawn on top of each other.
 */
export function layoutBlocks(tasks: Task[], day: Date, rangeStartMin: number): Block[] {
  const dayStart = startOfDay(day).getTime();
  const items = tasks
    .map((t) => {
      const s = parseISO(t.scheduledStart);
      const e = parseISO(t.scheduledEnd);
      if (!s || !e) return null;
      const startMin = Math.max(0, (s.getTime() - dayStart) / 60000);
      const endMin = Math.min(24 * 60, Math.max(startMin + 15, (e.getTime() - dayStart) / 60000));
      return { task: t, startMin, endMin };
    })
    .filter((x): x is { task: Task; startMin: number; endMin: number } => x !== null)
    .sort((a, b) => a.startMin - b.startMin || a.endMin - b.endMin);

  const blocks: Block[] = [];
  let group: typeof items = [];
  let groupEnd = -1;
  const flush = () => {
    if (group.length === 0) return;
    const colEnds: number[] = [];
    const placed = group.map((it) => {
      let col = colEnds.findIndex((end) => end <= it.startMin);
      if (col === -1) {
        col = colEnds.length;
        colEnds.push(it.endMin);
      } else colEnds[col] = it.endMin;
      return { it, col };
    });
    for (const { it, col } of placed) {
      blocks.push({ task: it.task, top: it.startMin - rangeStartMin, height: it.endMin - it.startMin, col, cols: colEnds.length });
    }
    group = [];
  };
  for (const it of items) {
    if (group.length > 0 && it.startMin >= groupEnd) flush();
    group.push(it);
    groupEnd = group.length === 1 ? it.endMin : Math.max(groupEnd, it.endMin);
  }
  flush();
  return blocks;
}

/** Visible hour range: at least 07:00-20:00, widened to include every block. */
export function visibleRange(tasks: Task[]): { startHour: number; endHour: number } {
  let start = 7;
  let end = 20;
  for (const t of tasks) {
    const s = parseISO(t.scheduledStart);
    const e = parseISO(t.scheduledEnd);
    if (s) start = Math.min(start, s.getHours());
    if (e) end = Math.max(end, e.getMinutes() > 0 || e.getHours() === 0 ? (e.getHours() === 0 ? 24 : e.getHours() + 1) : e.getHours());
  }
  return { startHour: Math.max(0, start), endHour: Math.min(24, end) };
}
