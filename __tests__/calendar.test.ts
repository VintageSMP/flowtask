import { dayLoad, groupByDay, itemsFor, layoutBlocks, monthGrid, visibleRange, weekDays } from '@/features/calendar/grid';
import { at, makeTask } from './helpers';

describe('monthGrid', () => {
  it('always has 42 consecutive days and starts on the configured weekday', () => {
    for (const ws of [0, 1] as const) {
      const g = monthGrid(at(2026, 3, 15), ws);
      expect(g).toHaveLength(42);
      expect(g[0].getDay()).toBe(ws);
      for (let i = 1; i < 42; i++) expect(g[i].getDate() === g[i - 1].getDate()).toBe(false);
    }
  });
  it('contains the whole month, including leap day', () => {
    const feb = monthGrid(at(2028, 2, 10), 1).filter((d) => d.getMonth() === 1);
    expect(feb).toHaveLength(29);
    const mar = monthGrid(at(2026, 3, 10), 1).filter((d) => d.getMonth() === 2);
    expect(mar).toHaveLength(31);
  });
  it('Monday-start March 2026 begins on 23 Feb', () => {
    const g = monthGrid(at(2026, 3, 15), 1);
    expect(g[0]).toEqual(at(2026, 2, 23));
  });
});

describe('weekDays', () => {
  it('returns the 7 days of the anchor week', () => {
    const w = weekDays(at(2026, 3, 11), 1); // Wednesday
    expect(w[0]).toEqual(at(2026, 3, 9));
    expect(w[6]).toEqual(at(2026, 3, 15));
    expect(weekDays(at(2026, 3, 11), 0)[0]).toEqual(at(2026, 3, 8));
  });
});

describe('groupByDay', () => {
  const a = makeTask({ title: 'a', scheduledStart: at(2026, 3, 11, 14).toISOString(), scheduledEnd: at(2026, 3, 11, 15).toISOString(), dueAt: at(2026, 3, 13, 9).toISOString() });
  const b = makeTask({ title: 'b', scheduledStart: at(2026, 3, 11, 9).toISOString(), scheduledEnd: at(2026, 3, 11, 10).toISOString() });
  const gone = makeTask({ title: 'gone', dueAt: at(2026, 3, 11, 9).toISOString(), deletedAt: '2026-03-01T00:00:00.000Z' });
  const m = groupByDay([a, b, gone]);

  it('lists slots on their day sorted by start, and deadlines on theirs', () => {
    expect(itemsFor(m, at(2026, 3, 11)).scheduled.map((t) => t.title)).toEqual(['b', 'a']);
    expect(itemsFor(m, at(2026, 3, 13)).deadlines.map((t) => t.title)).toEqual(['a']);
  });
  it('skips deleted tasks and returns empty for quiet days', () => {
    expect(itemsFor(m, at(2026, 3, 11)).deadlines).toHaveLength(0);
    expect(itemsFor(m, at(2026, 3, 20))).toEqual({ scheduled: [], deadlines: [] });
  });
  it('dayLoad counts a task once even if it has a slot and a deadline that day, and ignores completed', () => {
    const both = makeTask({ scheduledStart: at(2026, 3, 12, 9).toISOString(), scheduledEnd: at(2026, 3, 12, 10).toISOString(), dueAt: at(2026, 3, 12, 17).toISOString() });
    const done = makeTask({ dueAt: at(2026, 3, 12, 11).toISOString(), completedAt: '2026-03-12T08:00:00.000Z' });
    expect(dayLoad(groupByDay([both, done]), at(2026, 3, 12))).toBe(1);
  });
});

describe('layoutBlocks', () => {
  const slot = (h1: number, m1: number, h2: number, m2: number) =>
    makeTask({ scheduledStart: at(2026, 3, 11, h1, m1).toISOString(), scheduledEnd: at(2026, 3, 11, h2, m2).toISOString() });

  it('positions a single block relative to the range start', () => {
    const [b] = layoutBlocks([slot(9, 30, 10, 30)], at(2026, 3, 11), 7 * 60);
    expect(b).toMatchObject({ top: 150, height: 60, col: 0, cols: 1 });
  });
  it('puts overlapping tasks in side-by-side columns', () => {
    const blocks = layoutBlocks([slot(9, 0, 10, 0), slot(9, 30, 10, 30), slot(9, 45, 10, 15)], at(2026, 3, 11), 0);
    expect(blocks.map((b) => b.cols)).toEqual([3, 3, 3]);
    expect(new Set(blocks.map((b) => b.col)).size).toBe(3);
  });
  it('reuses a column once an earlier block has ended, and keeps separate groups independent', () => {
    const blocks = layoutBlocks([slot(9, 0, 10, 0), slot(9, 30, 10, 30), slot(10, 0, 11, 0), slot(13, 0, 14, 0)], at(2026, 3, 11), 0);
    const byStart = (h: number, m: number) => blocks.find((b) => b.top === h * 60 + m)!;
    expect(byStart(10, 0).col).toBe(0); // reuses the first column
    expect(byStart(13, 0).cols).toBe(1); // a separate, non-overlapping group
  });
  it('gives zero-length tasks a minimum height', () => {
    const [b] = layoutBlocks([slot(9, 0, 9, 0)], at(2026, 3, 11), 0);
    expect(b.height).toBe(15);
  });
});

describe('visibleRange', () => {
  it('defaults to 07:00-20:00 and widens for early or late tasks', () => {
    expect(visibleRange([])).toEqual({ startHour: 7, endHour: 20 });
    const early = makeTask({ scheduledStart: at(2026, 3, 11, 5, 30).toISOString(), scheduledEnd: at(2026, 3, 11, 6, 0).toISOString() });
    const late = makeTask({ scheduledStart: at(2026, 3, 11, 21, 0).toISOString(), scheduledEnd: at(2026, 3, 11, 22, 30).toISOString() });
    expect(visibleRange([early, late])).toEqual({ startHour: 5, endHour: 23 });
  });
});
