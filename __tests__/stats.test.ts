import {
  bestHour,
  buildInsights,
  completedByPriority,
  completedByProject,
  completionTrend,
  currentStreak,
  dailyBuckets,
  movingAverage,
  rangeStats,
  todaySummary,
  upcomingDeadlines,
} from '@/features/stats/stats';
import { at, makeTask } from './helpers';

const NOW = at(2026, 3, 11, 15, 0); // Wednesday

const done = (d: Date, extra = {}) => makeTask({ completedAt: d.toISOString(), ...extra });

describe('todaySummary', () => {
  it('counts due-today, scheduled-today and overdue as open, and today completions as done', () => {
    const dueToday = makeTask({ dueAt: at(2026, 3, 11, 18).toISOString() });
    const scheduledToday = makeTask({
      scheduledStart: at(2026, 3, 11, 16).toISOString(),
      scheduledEnd: at(2026, 3, 11, 17).toISOString(),
    });
    const overdue = makeTask({ dueAt: at(2026, 3, 9, 12).toISOString() });
    const future = makeTask({ dueAt: at(2026, 3, 20, 12).toISOString() });
    const doneToday = done(at(2026, 3, 11, 9));
    const doneYesterday = done(at(2026, 3, 10, 9));
    const s = todaySummary([dueToday, scheduledToday, overdue, future, doneToday, doneYesterday], NOW);
    expect(s.open).toHaveLength(3);
    expect(s.done).toHaveLength(1);
    expect(s.overdue).toHaveLength(1);
    expect(s.total).toBe(4);
    expect(s.percent).toBe(25);
  });

  it('is 0% with nothing planned and ignores deleted tasks', () => {
    const gone = makeTask({ dueAt: at(2026, 3, 11, 18).toISOString(), deletedAt: '2026-03-11T00:00:00.000Z' });
    expect(todaySummary([gone], NOW)).toMatchObject({ total: 0, percent: 0 });
  });

  it('sums planned minutes of open tasks', () => {
    const a = makeTask({ dueAt: at(2026, 3, 11, 18).toISOString(), estimateMin: 45 });
    const b = makeTask({ dueAt: at(2026, 3, 11, 19).toISOString(), estimateMin: 15 });
    expect(todaySummary([a, b], NOW).plannedMinutes).toBe(60);
  });
});

describe('upcomingDeadlines', () => {
  it('returns open future deadlines in the window, soonest first, excluding overdue', () => {
    const later = makeTask({ dueAt: at(2026, 3, 15, 12).toISOString() });
    const sooner = makeTask({ dueAt: at(2026, 3, 12, 12).toISOString() });
    const beyond = makeTask({ dueAt: at(2026, 3, 25, 12).toISOString() });
    const overdue = makeTask({ dueAt: at(2026, 3, 10, 12).toISOString() });
    const finished = makeTask({ dueAt: at(2026, 3, 12, 8).toISOString(), completedAt: '2026-03-11T08:00:00.000Z' });
    const r = upcomingDeadlines([later, sooner, beyond, overdue, finished], NOW, 7);
    expect(r.map((t) => t.id)).toEqual([sooner.id, later.id]);
  });
});

describe('dailyBuckets', () => {
  it('buckets completions per day, oldest first, with zeros for empty days', () => {
    const tasks = [done(at(2026, 3, 11, 9), { estimateMin: 30 }), done(at(2026, 3, 11, 10), { estimateMin: 60 }), done(at(2026, 3, 9, 10))];
    const b = dailyBuckets(tasks, 3, NOW);
    expect(b).toHaveLength(3);
    expect(b.map((x) => x.completed)).toEqual([1, 0, 2]);
    expect(b[2].minutes).toBe(90);
    expect(b[0].date).toEqual(at(2026, 3, 9));
  });

  it('ignores completions outside the window', () => {
    const b = dailyBuckets([done(at(2026, 2, 1, 9))], 7, NOW);
    expect(b.reduce((s, x) => s + x.completed, 0)).toBe(0);
  });
});

describe('currentStreak', () => {
  it('counts consecutive days ending today', () => {
    const tasks = [done(at(2026, 3, 11, 9)), done(at(2026, 3, 10, 9)), done(at(2026, 3, 9, 9)), done(at(2026, 3, 7, 9))];
    expect(currentStreak(tasks, NOW)).toBe(3);
  });

  it('keeps the streak alive if today has no completion yet', () => {
    const tasks = [done(at(2026, 3, 10, 9)), done(at(2026, 3, 9, 9))];
    expect(currentStreak(tasks, NOW)).toBe(2);
  });

  it('is zero after a missed day', () => {
    expect(currentStreak([done(at(2026, 3, 8, 9))], NOW)).toBe(0);
  });
});

describe('rangeStats and trend', () => {
  const tasks = [
    done(at(2026, 3, 11, 9), { estimateMin: 30 }),
    done(at(2026, 3, 10, 9), { estimateMin: 30 }),
    done(at(2026, 3, 9, 9), { estimateMin: 60 }),
    makeTask({ dueAt: at(2026, 3, 10, 12).toISOString() }), // missed: due in range, still open
    done(at(2026, 3, 3, 9)), // previous window
  ];

  it('computes completed, missed, rate, focus minutes', () => {
    const s = rangeStats(tasks, 3, NOW);
    expect(s.completed).toBe(3);
    expect(s.missed).toBe(1);
    expect(s.rate).toBe(75);
    expect(s.focusMinutes).toBe(120);
    expect(s.avgPerDay).toBe(1);
  });

  it('does not count a future deadline as missed', () => {
    const s = rangeStats([makeTask({ dueAt: at(2026, 3, 11, 23).toISOString() })], 3, NOW);
    expect(s.missed).toBe(0);
  });

  it('compares with the previous window', () => {
    // last 3 days = 3, previous 3 days (Mar 6-8) = 0 -> +100
    expect(completionTrend(tasks, 3, NOW)).toBe(100);
    expect(completionTrend([], 3, NOW)).toBeNull();
    const t2 = [done(at(2026, 3, 11, 9)), done(at(2026, 3, 8, 9)), done(at(2026, 3, 7, 9))];
    expect(completionTrend(t2, 3, NOW)).toBe(-50);
  });
});

describe('breakdowns', () => {
  it('movingAverage keeps length and smooths', () => {
    expect(movingAverage([0, 3, 6], 2)).toEqual([0, 1.5, 4.5]);
  });

  it('groups completions by priority and project', () => {
    const tasks = [
      done(at(2026, 3, 11, 9), { priority: 'high', projectId: 'p1' }),
      done(at(2026, 3, 11, 10), { priority: 'high', projectId: 'p1' }),
      done(at(2026, 3, 10, 10), { priority: 'low', projectId: null }),
    ];
    expect(completedByPriority(tasks, 7, NOW)).toEqual({ low: 1, medium: 0, high: 2, urgent: 0 });
    const proj = completedByProject(tasks, [{ id: 'p1', name: 'Work', color: '#fff', createdAt: '', updatedAt: '', deletedAt: null }], 7, NOW);
    expect(proj[0]).toMatchObject({ name: 'Work', completed: 2 });
    expect(proj[1]).toMatchObject({ name: 'No project', completed: 1 });
  });

  it('finds the best hour', () => {
    const tasks = [done(at(2026, 3, 11, 10, 5)), done(at(2026, 3, 10, 10, 40)), done(at(2026, 3, 9, 14))];
    expect(bestHour(tasks, 7, NOW)).toBe(10);
    expect(bestHour([], 7, NOW)).toBeNull();
  });
});

describe('buildInsights', () => {
  it('asks for data when there is none', () => {
    expect(buildInsights([], NOW)).toHaveLength(1);
  });

  it('produces readable insights from real data', () => {
    const tasks = [
      done(at(2026, 3, 11, 10)),
      done(at(2026, 3, 10, 10)),
      done(at(2026, 3, 9, 10)),
      makeTask({ dueAt: at(2026, 3, 8, 10).toISOString() }),
    ];
    const out = buildInsights(tasks, NOW);
    expect(out.length).toBeGreaterThanOrEqual(3);
    expect(out.join(' ')).toMatch(/streak/i);
    expect(out.join(' ')).toMatch(/overdue/i);
  });
});

describe('weeklyBuckets', () => {
  const { weeklyBuckets } = require('@/features/stats/stats') as typeof import('@/features/stats/stats');

  it('buckets completions into calendar weeks, oldest first, Monday start', () => {
    // NOW is Wed 11 Mar. Weeks: 23 Feb, 2 Mar, 9 Mar.
    const tasks = [
      done(at(2026, 3, 11, 9), { estimateMin: 30 }), // week of 9 Mar
      done(at(2026, 3, 9, 0, 0)), // Monday 00:00 belongs to the week of 9 Mar
      done(at(2026, 3, 8, 23, 59)), // Sunday night belongs to the week of 2 Mar
      done(at(2026, 2, 24, 12)), // week of 23 Feb
      done(at(2026, 1, 1, 12)), // outside the range
    ];
    const w = weeklyBuckets(tasks, 3, NOW, 1);
    expect(w.map((b) => b.start)).toEqual([at(2026, 2, 23), at(2026, 3, 2), at(2026, 3, 9)]);
    expect(w.map((b) => b.completed)).toEqual([1, 1, 2]);
    expect(w[2].minutes).toBe(60);
  });

  it('respects a Sunday week start', () => {
    const w = weeklyBuckets([done(at(2026, 3, 8, 12))], 2, NOW, 0);
    expect(w[1].start).toEqual(at(2026, 3, 8));
    expect(w[1].completed).toBe(1);
  });

  it('ignores future completions and deleted tasks', () => {
    const w = weeklyBuckets([done(at(2026, 3, 20, 9)), done(at(2026, 3, 10, 9), { deletedAt: '2026-03-10T10:00:00.000Z' })], 2, NOW, 1);
    expect(w.reduce((s, b) => s + b.completed, 0)).toBe(0);
  });

  it('is correct across a DST change (Europe/Amsterdam springs forward on 29 Mar 2026)', () => {
    const now = at(2026, 4, 1, 12);
    const w = weeklyBuckets([done(at(2026, 3, 29, 12)), done(at(2026, 3, 30, 0, 30))], 2, now, 1);
    // 29 Mar (Sunday) belongs to the week of 23 Mar; 30 Mar 00:30 to the week of 30 Mar.
    expect(w.map((b) => b.completed)).toEqual([1, 1]);
  });
});
