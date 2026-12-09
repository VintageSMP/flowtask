import { MAX_PENDING, buildNotificationPlan, planSignature } from '@/features/notifications/plan';
import { DEFAULT_NOTIFICATIONS } from '@/store/settingsStore';
import { at, makeTask } from './helpers';

const NOW = at(2026, 3, 11, 8, 0); // Wednesday
const WORKDAYS = [1, 2, 3, 4, 5];
const prefs = (over = {}) => ({ ...DEFAULT_NOTIFICATIONS, dailyPlan: false, ...over });
const plan = (tasks: ReturnType<typeof makeTask>[], p = prefs()) => buildNotificationPlan({ tasks, prefs: p, now: NOW, workDays: WORKDAYS });

describe('task reminders', () => {
  it('fires before the scheduled start', () => {
    const t = makeTask({ scheduledStart: at(2026, 3, 11, 10).toISOString(), scheduledEnd: at(2026, 3, 11, 11).toISOString(), reminderMin: 15 });
    const [n] = plan([t], prefs({ deadlineReminders: false }));
    expect(n.kind).toBe('task');
    expect(n.at).toEqual(at(2026, 3, 11, 9, 45));
    expect(n.title).toBe(t.title);
    expect(n.body).toMatch(/in 15 min/);
  });

  it('falls back to the deadline when the task has no slot', () => {
    const t = makeTask({ dueAt: at(2026, 3, 12, 17).toISOString(), reminderMin: 60 });
    const [n] = plan([t], prefs({ deadlineReminders: false }));
    expect(n.at).toEqual(at(2026, 3, 12, 16));
    expect(n.body).toMatch(/Due in 1 hour/);
  });

  it('skips tasks without a reminder, or with no time to anchor to', () => {
    expect(plan([makeTask({ dueAt: at(2026, 3, 12, 17).toISOString() })], prefs({ deadlineReminders: false }))).toHaveLength(0);
    expect(plan([makeTask({ reminderMin: 10 })])).toHaveLength(0);
  });

  it('never schedules in the past', () => {
    const t = makeTask({ scheduledStart: at(2026, 3, 11, 8, 5).toISOString(), scheduledEnd: at(2026, 3, 11, 9).toISOString(), reminderMin: 30 });
    expect(plan([t], prefs({ deadlineReminders: false }))).toHaveLength(0);
  });

  it('respects the master toggle', () => {
    const t = makeTask({ dueAt: at(2026, 3, 12, 17).toISOString(), reminderMin: 15 });
    expect(plan([t], prefs({ taskReminders: false, deadlineReminders: false }))).toHaveLength(0);
  });
});

describe('deadline reminders', () => {
  it('fires the configured lead time before the deadline', () => {
    const t = makeTask({ dueAt: at(2026, 3, 12, 17).toISOString() });
    const [n] = plan([t], prefs({ deadlineLeadMin: 120 }));
    expect(n.kind).toBe('deadline');
    expect(n.at).toEqual(at(2026, 3, 12, 15));
    expect(n.title).toBe('Deadline in 2 hours');
    expect(n.body).toBe(t.title);
  });

  it('does not duplicate a task reminder at the exact same moment', () => {
    const t = makeTask({ dueAt: at(2026, 3, 12, 17).toISOString(), reminderMin: 60 });
    const kinds = plan([t], prefs({ deadlineLeadMin: 60 })).map((n) => n.kind);
    expect(kinds).toEqual(['task']);
  });

  it('ignores completed and deleted tasks', () => {
    const due = at(2026, 3, 12, 17).toISOString();
    expect(plan([makeTask({ dueAt: due, completedAt: '2026-03-11T07:00:00.000Z' }), makeTask({ dueAt: due, deletedAt: '2026-03-11T07:00:00.000Z' })])).toHaveLength(0);
  });
});

describe('daily plan', () => {
  const daily = (tasks: ReturnType<typeof makeTask>[], over = {}) => plan(tasks, prefs({ dailyPlan: true, deadlineReminders: false, taskReminders: false, ...over }));

  it('schedules one per upcoming working day at the chosen time, skipping weekends', () => {
    const list = daily([]);
    // Wed 08:00 is "now", so today at 08:00 is not in the future; Thu, Fri, Mon, Tue, Wed(next) fit in the 7 day window: Thu Fri Mon Tue = 4 within 7 days after today
    const days = list.map((n) => n.at.getDay());
    expect(days.every((d) => WORKDAYS.includes(d))).toBe(true);
    expect(list.every((n) => n.at.getHours() === 8 && n.at.getMinutes() === 0)).toBe(true);
    expect(list.length).toBeGreaterThanOrEqual(4);
  });

  it("includes today when the time is still ahead", () => {
    const list = daily([], { dailyPlanTimeMin: 9 * 60 });
    expect(list[0].at).toEqual(at(2026, 3, 11, 9, 0));
    expect(list[0].title).toBe('Your plan for today');
  });

  it("summarises that day's tasks", () => {
    const tasks = [
      makeTask({ title: 'Ship it', scheduledStart: at(2026, 3, 12, 10).toISOString(), scheduledEnd: at(2026, 3, 12, 11).toISOString() }),
      makeTask({ title: 'Other', dueAt: at(2026, 3, 12, 17).toISOString() }),
    ];
    const thu = daily(tasks).find((n) => n.at.getDate() === 12)!;
    expect(thu.body).toMatch(/2 tasks/);
    expect(thu.body).toMatch(/and 1 more/);
  });

  it('is empty-state friendly', () => {
    expect(daily([])[0].body).toMatch(/Nothing is scheduled/);
  });
});

describe('limits and stability', () => {
  it('caps the plan and keeps the soonest notifications', () => {
    const tasks = Array.from({ length: 100 }, (_, i) => makeTask({ dueAt: new Date(NOW.getTime() + (i + 2) * 3_600_000).toISOString(), reminderMin: 5 }));
    const list = plan(tasks, prefs({ deadlineReminders: false }));
    expect(list).toHaveLength(MAX_PENDING);
    const sorted = [...list].sort((a, b) => a.at.getTime() - b.at.getTime());
    expect(list).toEqual(sorted);
    // the 60 earliest of 100
    expect(list[list.length - 1].at.getTime()).toBeLessThan(NOW.getTime() + 62 * 3_600_000);
  });

  it('is deterministic and the signature changes when content changes', () => {
    const t = makeTask({ dueAt: at(2026, 3, 12, 17).toISOString() });
    expect(planSignature(plan([t]))).toBe(planSignature(plan([t])));
    expect(planSignature(plan([t]))).not.toBe(planSignature(plan([{ ...t, title: 'renamed' }])));
  });
});
