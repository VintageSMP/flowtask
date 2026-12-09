import {
  conflictsWith,
  findConflicts,
  findMissedTasks,
  planDuration,
  planTasks,
  suggestReschedule,
  urgencyScore,
  workWindows,
} from '@/features/scheduler/scheduler';
import { overlaps } from '@/lib/dates';
import { WORK, at, makeTask } from './helpers';

// Wednesday 2026-03-11
const NOW = at(2026, 3, 11, 8, 0);

describe('planDuration', () => {
  it('rounds up to the 5-minute grid with a 5-minute floor', () => {
    expect(planDuration(0)).toBe(5);
    expect(planDuration(7)).toBe(10);
    expect(planDuration(30)).toBe(30);
    expect(planDuration(NaN)).toBe(30);
  });
});

describe('workWindows', () => {
  it('starts at the work start when now is earlier', () => {
    const w = workWindows(WORK, NOW, 1);
    expect(w).toHaveLength(1);
    expect(new Date(w[0].start)).toEqual(at(2026, 3, 11, 9, 0));
    expect(new Date(w[0].end)).toEqual(at(2026, 3, 11, 17, 0));
  });

  it('trims the part of today that is already over, on the 5-minute grid', () => {
    const w = workWindows(WORK, at(2026, 3, 11, 13, 2), 1);
    expect(new Date(w[0].start)).toEqual(at(2026, 3, 11, 13, 5));
  });

  it('drops today entirely after hours and skips non-working days', () => {
    // Friday 2026-03-13 at 18:00: today is over, Sat/Sun skipped, Monday is next.
    const w = workWindows(WORK, at(2026, 3, 13, 18, 0), 2);
    expect(w).toHaveLength(2);
    expect(new Date(w[0].start)).toEqual(at(2026, 3, 16, 9, 0));
    expect(new Date(w[1].start)).toEqual(at(2026, 3, 17, 9, 0));
  });

  it('counts working days, so a weekend does not shrink the horizon', () => {
    // From Friday morning, 3 working days = Fri, Mon, Tue.
    const w = workWindows(WORK, at(2026, 3, 13, 8, 0), 3);
    expect(w.map((x) => new Date(x.start).getDate())).toEqual([13, 16, 17]);
  });

  it('returns nothing when no working days are configured', () => {
    expect(workWindows({ ...WORK, workDays: [] }, NOW, 3)).toEqual([]);
  });
});

describe('planTasks (basic)', () => {
  it('places tasks back to back inside working hours', () => {
    const a = makeTask({ estimateMin: 60, priority: 'high' });
    const b = makeTask({ estimateMin: 30, priority: 'low' });
    const r = planTasks([a, b], WORK, { now: NOW, mode: 'basic' });
    expect(r.unplaced).toHaveLength(0);
    const pa = r.placements.find((p) => p.taskId === a.id)!;
    const pb = r.placements.find((p) => p.taskId === b.id)!;
    expect(pa.start).toEqual(at(2026, 3, 11, 9, 0));
    expect(pa.end).toEqual(at(2026, 3, 11, 10, 0));
    expect(pb.start).toEqual(at(2026, 3, 11, 10, 0));
  });

  it('orders by priority and deadline pressure', () => {
    const lowNoDue = makeTask({ priority: 'low' });
    const urgentSoon = makeTask({ priority: 'urgent', dueAt: at(2026, 3, 11, 12).toISOString() });
    const mediumLater = makeTask({ priority: 'medium', dueAt: at(2026, 3, 20, 12).toISOString() });
    const r = planTasks([lowNoDue, mediumLater, urgentSoon], WORK, { now: NOW, mode: 'basic' });
    expect(r.placements.map((p) => p.taskId)).toEqual([urgentSoon.id, mediumLater.id, lowNoDue.id]);
  });

  it('scores overdue tasks above everything of the same priority', () => {
    const overdue = makeTask({ priority: 'medium', dueAt: at(2026, 3, 10, 12).toISOString() });
    const fresh = makeTask({ priority: 'medium', dueAt: at(2026, 3, 11, 12).toISOString() });
    expect(urgencyScore(overdue, NOW)).toBeGreaterThan(urgencyScore(fresh, NOW));
  });

  it('never double-books pinned tasks', () => {
    const pinned = makeTask({
      pinned: true,
      scheduledStart: at(2026, 3, 11, 9, 0).toISOString(),
      scheduledEnd: at(2026, 3, 11, 11, 0).toISOString(),
    });
    const t = makeTask({ estimateMin: 60 });
    const r = planTasks([pinned, t], WORK, { now: NOW, mode: 'basic' });
    expect(r.placements).toHaveLength(1);
    expect(r.placements[0].start).toEqual(at(2026, 3, 11, 11, 0));
  });

  it('fits tasks into the gaps between pinned tasks', () => {
    const pinned = makeTask({
      pinned: true,
      scheduledStart: at(2026, 3, 11, 10, 0).toISOString(),
      scheduledEnd: at(2026, 3, 11, 11, 0).toISOString(),
    });
    const small = makeTask({ estimateMin: 45 });
    const big = makeTask({ estimateMin: 90, priority: 'urgent' });
    const r = planTasks([pinned, small, big], WORK, { now: NOW, mode: 'basic' });
    const pBig = r.placements.find((p) => p.taskId === big.id)!;
    const pSmall = r.placements.find((p) => p.taskId === small.id)!;
    // 09:00-10:00 gap only fits the 45-minute task; the 90-minute one goes after the pinned block.
    expect(pSmall.start).toEqual(at(2026, 3, 11, 9, 0));
    expect(pBig.start).toEqual(at(2026, 3, 11, 11, 0));
  });

  it('ignores completed, deleted and pinned-in-the-past tasks', () => {
    const done = makeTask({ completedAt: '2026-03-10T10:00:00.000Z' });
    const gone = makeTask({ deletedAt: '2026-03-10T10:00:00.000Z' });
    const pastPinned = makeTask({
      pinned: true,
      scheduledStart: at(2026, 3, 11, 7, 0).toISOString(),
      scheduledEnd: at(2026, 3, 11, 7, 30).toISOString(),
    });
    const t = makeTask();
    const r = planTasks([done, gone, pastPinned, t], WORK, { now: NOW, mode: 'basic' });
    expect(r.placements.map((p) => p.taskId)).toEqual([t.id]);
  });

  it('flags a task that cannot meet its deadline as late', () => {
    const t = makeTask({ estimateMin: 120, dueAt: at(2026, 3, 11, 10, 0).toISOString() });
    const r = planTasks([t], WORK, { now: NOW, mode: 'basic' });
    expect(r.placements[0].late).toBe(true);
  });

  it('spills into the next working day and skips the weekend', () => {
    // Friday 2026-03-13 at 16:00 with 60 minutes left of work time: second task goes to Monday.
    const a = makeTask({ estimateMin: 60, priority: 'high' });
    const b = makeTask({ estimateMin: 60, priority: 'low' });
    const r = planTasks([a, b], WORK, { now: at(2026, 3, 13, 16, 0), mode: 'basic' });
    expect(r.placements.find((p) => p.taskId === a.id)!.start).toEqual(at(2026, 3, 13, 16, 0));
    expect(r.placements.find((p) => p.taskId === b.id)!.start).toEqual(at(2026, 3, 16, 9, 0));
  });

  it('reports tasks longer than any working day as too-long', () => {
    const t = makeTask({ estimateMin: 12 * 60 });
    const r = planTasks([t], WORK, { now: NOW, mode: 'basic' });
    expect(r.placements).toHaveLength(0);
    expect(r.unplaced).toEqual([{ taskId: t.id, reason: 'too-long' }]);
  });

  it('reports no-capacity when the horizon is full', () => {
    // Basic horizon is 3 days: Wed, Thu, Fri = 3 x 8h = 24h. Fill it with 8h-tasks plus one more.
    const tasks = Array.from({ length: 4 }, () => makeTask({ estimateMin: 8 * 60 }));
    const r = planTasks(tasks, WORK, { now: NOW, mode: 'basic' });
    expect(r.placements).toHaveLength(3);
    expect(r.unplaced).toHaveLength(1);
    expect(r.unplaced[0].reason).toBe('no-capacity');
  });

  it('is deterministic', () => {
    const tasks = Array.from({ length: 12 }, (_, i) =>
      makeTask({ estimateMin: 15 + (i % 4) * 15, priority: (['low', 'medium', 'high', 'urgent'] as const)[i % 4] }),
    );
    const a = planTasks(tasks, WORK, { now: NOW, mode: 'basic' });
    const b = planTasks([...tasks].reverse(), WORK, { now: NOW, mode: 'basic' });
    expect(a).toEqual(b);
  });
});

describe('planTasks (advanced)', () => {
  it('adds the configured buffer between tasks', () => {
    const a = makeTask({ estimateMin: 30, priority: 'high' });
    const b = makeTask({ estimateMin: 30, priority: 'low' });
    const r = planTasks([a, b], { ...WORK, bufferMin: 10 }, { now: NOW, mode: 'advanced' });
    const pa = r.placements.find((p) => p.taskId === a.id)!;
    const pb = r.placements.find((p) => p.taskId === b.id)!;
    expect(pb.start.getTime() - pa.end.getTime()).toBe(10 * 60_000);
  });

  it('basic mode ignores the buffer', () => {
    const a = makeTask({ estimateMin: 30, priority: 'high' });
    const b = makeTask({ estimateMin: 30, priority: 'low' });
    const r = planTasks([a, b], { ...WORK, bufferMin: 10 }, { now: NOW, mode: 'basic' });
    const pa = r.placements.find((p) => p.taskId === a.id)!;
    const pb = r.placements.find((p) => p.taskId === b.id)!;
    expect(pb.start).toEqual(pa.end);
  });

  it('looks further ahead than basic mode', () => {
    const tasks = Array.from({ length: 5 }, () => makeTask({ estimateMin: 8 * 60 }));
    const basic = planTasks(tasks, WORK, { now: NOW, mode: 'basic' });
    const adv = planTasks(tasks, WORK, { now: NOW, mode: 'advanced' });
    expect(basic.unplaced.length).toBeGreaterThan(0);
    expect(adv.unplaced).toHaveLength(0);
  });

  it('picks the earliest-deadline ordering when it misses fewer deadlines', () => {
    // Urgent-priority task with a distant deadline would normally go first and push
    // the short high-priority task past its deadline. EDF keeps both on time.
    const urgentLong = makeTask({ priority: 'urgent', estimateMin: 3 * 60, dueAt: at(2026, 3, 13, 17).toISOString() });
    const highShort = makeTask({ priority: 'high', estimateMin: 60, dueAt: at(2026, 3, 11, 10, 0).toISOString() });
    const r = planTasks([urgentLong, highShort], WORK, { now: NOW, mode: 'advanced' });
    expect(r.placements.every((p) => !p.late)).toBe(true);
    expect(r.placements.find((p) => p.taskId === highShort.id)!.start).toEqual(at(2026, 3, 11, 9, 0));
  });

  it('lists at-risk tasks', () => {
    const t = makeTask({ estimateMin: 30, dueAt: at(2026, 3, 11, 9, 45).toISOString() });
    const r = planTasks([t], WORK, { now: NOW, mode: 'advanced' });
    expect(r.atRisk).toContain(t.id);
  });
});

describe('property: any plan is conflict-free and inside working hours', () => {
  // Small seeded PRNG so failures are reproducible.
  function rng(seed: number) {
    let s = seed;
    return () => {
      s = (s * 1664525 + 1013904223) % 4294967296;
      return s / 4294967296;
    };
  }

  it.each([1, 2, 3, 4, 5, 6, 7, 8])('seed %i', (seed) => {
    const rand = rng(seed);
    const prios = ['low', 'medium', 'high', 'urgent'] as const;
    const tasks = Array.from({ length: 25 }, () =>
      makeTask({
        estimateMin: 5 + Math.floor(rand() * 20) * 15,
        priority: prios[Math.floor(rand() * 4)],
        dueAt: rand() > 0.4 ? new Date(NOW.getTime() + rand() * 6 * 86_400_000).toISOString() : null,
      }),
    );
    // One pinned block somewhere in the first two days.
    const ps = new Date(NOW.getTime() + 3600_000 * (2 + Math.floor(rand() * 20)));
    tasks.push(makeTask({ pinned: true, scheduledStart: ps.toISOString(), scheduledEnd: new Date(ps.getTime() + 3600_000).toISOString() }));

    for (const mode of ['basic', 'advanced'] as const) {
      const r = planTasks(tasks, { ...WORK, bufferMin: mode === 'advanced' ? 5 : 0 }, { now: NOW, mode });
      const blocks = [...r.placements];
      // inside working hours and on working days
      for (const p of blocks) {
        expect(WORK.workDays).toContain(p.start.getDay());
        expect(p.start.getHours() * 60 + p.start.getMinutes()).toBeGreaterThanOrEqual(WORK.workStartMin);
        expect(p.end.getHours() * 60 + p.end.getMinutes()).toBeLessThanOrEqual(WORK.workEndMin);
        expect(p.start.getTime()).toBeGreaterThanOrEqual(NOW.getTime());
        expect(p.start.toDateString()).toBe(p.end.toDateString());
      }
      // no overlaps between planned tasks
      for (let i = 0; i < blocks.length; i++) {
        for (let j = i + 1; j < blocks.length; j++) {
          expect(overlaps(blocks[i].start, blocks[i].end, blocks[j].start, blocks[j].end)).toBe(false);
        }
        // and none overlaps the pinned task
        expect(overlaps(blocks[i].start, blocks[i].end, ps, new Date(ps.getTime() + 3600_000))).toBe(false);
      }
      // every task is either placed or reported, never lost or duplicated
      const open = tasks.filter((t) => !t.pinned).length;
      expect(r.placements.length + r.unplaced.length).toBe(open);
    }
  });
});

describe('missed tasks and rescheduling', () => {
  const missed = () =>
    makeTask({
      title: 'missed',
      estimateMin: 60,
      scheduledStart: at(2026, 3, 11, 9, 0).toISOString(),
      scheduledEnd: at(2026, 3, 11, 10, 0).toISOString(),
    });

  it('finds open tasks whose slot has passed', () => {
    const m = missed();
    const future = makeTask({
      scheduledStart: at(2026, 3, 11, 15, 0).toISOString(),
      scheduledEnd: at(2026, 3, 11, 16, 0).toISOString(),
    });
    const done = makeTask({
      completedAt: '2026-03-11T09:30:00.000Z',
      scheduledStart: at(2026, 3, 11, 9, 0).toISOString(),
      scheduledEnd: at(2026, 3, 11, 10, 0).toISOString(),
    });
    const found = findMissedTasks([m, future, done], at(2026, 3, 11, 12, 0));
    expect(found.map((t) => t.id)).toEqual([m.id]);
  });

  it('moves only missed tasks and leaves future slots untouched', () => {
    const m = missed();
    const future = makeTask({
      scheduledStart: at(2026, 3, 11, 13, 0).toISOString(),
      scheduledEnd: at(2026, 3, 11, 14, 0).toISOString(),
    });
    const unscheduled = makeTask({ title: 'inbox' });
    const now = at(2026, 3, 11, 12, 0);
    const r = suggestReschedule([m, future, unscheduled], WORK, now, 'basic');
    expect(r.placements).toHaveLength(1);
    expect(r.placements[0].taskId).toBe(m.id);
    // 12:00-13:00 is free before the future task, and a 60 min task fits exactly.
    expect(r.placements[0].start).toEqual(at(2026, 3, 11, 12, 0));
    expect(r.placements[0].end).toEqual(at(2026, 3, 11, 13, 0));
  });

  it('does not suggest moving pinned tasks', () => {
    const m = { ...missed(), pinned: true };
    const r = suggestReschedule([m], WORK, at(2026, 3, 11, 12, 0), 'basic');
    expect(r.placements).toHaveLength(0);
  });

  it('skips past a future slot when the gap is too small', () => {
    const m = missed(); // 60 min
    const future = makeTask({
      scheduledStart: at(2026, 3, 11, 12, 30).toISOString(),
      scheduledEnd: at(2026, 3, 11, 14, 0).toISOString(),
    });
    const r = suggestReschedule([m, future], WORK, at(2026, 3, 11, 12, 0), 'basic');
    expect(r.placements[0].start).toEqual(at(2026, 3, 11, 14, 0));
  });
});

describe('conflicts', () => {
  it('finds overlapping scheduled tasks', () => {
    const a = makeTask({ scheduledStart: at(2026, 3, 11, 9).toISOString(), scheduledEnd: at(2026, 3, 11, 10).toISOString() });
    const b = makeTask({ scheduledStart: at(2026, 3, 11, 9, 30).toISOString(), scheduledEnd: at(2026, 3, 11, 10, 30).toISOString() });
    const c = makeTask({ scheduledStart: at(2026, 3, 11, 10).toISOString(), scheduledEnd: at(2026, 3, 11, 11).toISOString() });
    const pairs = findConflicts([a, b, c]);
    expect(pairs.map(([x, y]) => [x.id, y.id])).toEqual([
      [a.id, b.id],
      [b.id, c.id],
    ]);
  });

  it('checks a candidate slot against existing tasks, ignoring itself', () => {
    const a = makeTask({ scheduledStart: at(2026, 3, 11, 9).toISOString(), scheduledEnd: at(2026, 3, 11, 10).toISOString() });
    expect(conflictsWith([a], at(2026, 3, 11, 9, 30), at(2026, 3, 11, 10, 30))).toHaveLength(1);
    expect(conflictsWith([a], at(2026, 3, 11, 10), at(2026, 3, 11, 11))).toHaveLength(0);
    expect(conflictsWith([a], at(2026, 3, 11, 9, 30), at(2026, 3, 11, 10, 30), a.id)).toHaveLength(0);
  });
});
