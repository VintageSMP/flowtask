import { describeRecurrence, nextOccurrence } from '@/features/recurrence/recurrence';
import { at } from './helpers';

describe('nextOccurrence', () => {
  it('daily adds the interval and keeps the time of day', () => {
    const next = nextOccurrence(at(2026, 3, 10, 14, 30), { freq: 'daily', interval: 3 });
    expect(next).toEqual(at(2026, 3, 13, 14, 30));
  });

  it('daily crosses month and year boundaries', () => {
    expect(nextOccurrence(at(2026, 12, 31, 8), { freq: 'daily', interval: 1 })).toEqual(at(2027, 1, 1, 8));
  });

  it('daily stays on the same wall-clock time across a DST change', () => {
    // Europe/Amsterdam springs forward on 2026-03-29; wall-clock time must not drift.
    const next = nextOccurrence(at(2026, 3, 28, 9, 0), { freq: 'daily', interval: 1 });
    expect(next?.getHours()).toBe(9);
    expect(next?.getDate()).toBe(29);
  });

  it('weekly without weekdays repeats on the same weekday', () => {
    expect(nextOccurrence(at(2026, 3, 10, 9), { freq: 'weekly', interval: 1 })).toEqual(at(2026, 3, 17, 9));
    expect(nextOccurrence(at(2026, 3, 10, 9), { freq: 'weekly', interval: 2 })).toEqual(at(2026, 3, 24, 9));
  });

  it('weekly with weekdays picks the next listed day', () => {
    // 2026-03-09 is a Monday. Mon/Wed/Fri -> Wednesday.
    const rule = { freq: 'weekly' as const, interval: 1, weekdays: [1, 3, 5] };
    expect(nextOccurrence(at(2026, 3, 9, 9), rule)).toEqual(at(2026, 3, 11, 9));
    expect(nextOccurrence(at(2026, 3, 11, 9), rule)).toEqual(at(2026, 3, 13, 9));
    // Friday wraps to the next Monday.
    expect(nextOccurrence(at(2026, 3, 13, 9), rule)).toEqual(at(2026, 3, 16, 9));
  });

  it('weekly with weekdays and interval 2 skips the off week', () => {
    // Mon+Wed every 2 weeks. After Wed 11 Mar the next is Mon 23 Mar (not Mon 16 Mar).
    const rule = { freq: 'weekly' as const, interval: 2, weekdays: [1, 3] };
    expect(nextOccurrence(at(2026, 3, 9, 9), rule)).toEqual(at(2026, 3, 11, 9));
    expect(nextOccurrence(at(2026, 3, 11, 9), rule)).toEqual(at(2026, 3, 23, 9));
  });

  it('monthly clamps to the end of shorter months', () => {
    expect(nextOccurrence(at(2026, 1, 31, 9), { freq: 'monthly', interval: 1 })).toEqual(at(2026, 2, 28, 9));
    expect(nextOccurrence(at(2028, 1, 31, 9), { freq: 'monthly', interval: 1 })).toEqual(at(2028, 2, 29, 9));
  });

  it('monthly interval rolls over the year', () => {
    expect(nextOccurrence(at(2026, 11, 15, 9), { freq: 'monthly', interval: 3 })).toEqual(at(2027, 2, 15, 9));
  });

  it('returns null once the next date is past `until`', () => {
    const until = at(2026, 3, 12, 23, 59).toISOString();
    expect(nextOccurrence(at(2026, 3, 10, 9), { freq: 'daily', interval: 1, until })).toEqual(at(2026, 3, 11, 9));
    expect(nextOccurrence(at(2026, 3, 12, 9), { freq: 'daily', interval: 1, until })).toBeNull();
  });

  it('treats a bad interval as 1', () => {
    expect(nextOccurrence(at(2026, 3, 10, 9), { freq: 'daily', interval: 0 })).toEqual(at(2026, 3, 11, 9));
  });
});

describe('describeRecurrence', () => {
  it('describes rules in plain language', () => {
    expect(describeRecurrence(null)).toBe('Does not repeat');
    expect(describeRecurrence({ freq: 'daily', interval: 1 })).toBe('Every day');
    expect(describeRecurrence({ freq: 'monthly', interval: 2 })).toBe('Every 2 months');
    expect(describeRecurrence({ freq: 'weekly', interval: 1, weekdays: [5, 1] })).toBe('Every week on Mon, Fri');
  });
});
