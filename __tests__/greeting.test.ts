import { dayMessage, greetingFor } from '@/lib/greeting';
import { at } from './helpers';

describe('greetingFor', () => {
  it.each([
    [2, 'Good night'],
    [5, 'Good morning'],
    [11, 'Good morning'],
    [12, 'Good afternoon'],
    [17, 'Good afternoon'],
    [18, 'Good evening'],
    [23, 'Good evening'],
  ])('at %i:00 says %s', (h, text) => {
    expect(greetingFor(at(2026, 3, 11, h), '')).toBe(text);
  });
  it('uses only the first name and tolerates blanks', () => {
    expect(greetingFor(at(2026, 3, 11, 9), '  Sam   Rivera ')).toBe('Good morning, Sam');
    expect(greetingFor(at(2026, 3, 11, 9), '   ')).toBe('Good morning');
  });
});

describe('dayMessage', () => {
  it('reflects the state of the day', () => {
    expect(dayMessage(0, 0, 0)).toMatch(/Nothing planned/);
    expect(dayMessage(3, 3, 0)).toMatch(/All done/);
    expect(dayMessage(1, 4, 2)).toMatch(/2 overdue tasks need/);
    expect(dayMessage(1, 4, 1)).toMatch(/1 overdue task needs/);
    expect(dayMessage(0, 2, 0)).toMatch(/2 tasks to go/);
    expect(dayMessage(2, 3, 0)).toMatch(/1 left/);
  });
});
