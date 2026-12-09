import { filterCounts, matchesSearch, queryTasks, sortTasks } from '@/features/tasks/filter';
import { at, makeTask } from './helpers';

const NOW = at(2026, 3, 11, 12, 0);
const iso = (d: Date) => d.toISOString();
const q = (filter: Parameters<typeof queryTasks>[1]['filter'], extra = {}) => ({ filter, search: '', ...extra });

const overdue = makeTask({ title: 'overdue', dueAt: iso(at(2026, 3, 9, 9)) });
const dueToday = makeTask({ title: 'due today', dueAt: iso(at(2026, 3, 11, 18)) });
const slotToday = makeTask({ title: 'slot today', scheduledStart: iso(at(2026, 3, 11, 15)), scheduledEnd: iso(at(2026, 3, 11, 16)) });
const later = makeTask({ title: 'later', dueAt: iso(at(2026, 3, 20, 9)) });
const nodate = makeTask({ title: 'someday' });
const done = makeTask({ title: 'finished', completedAt: iso(at(2026, 3, 10, 9)) });
const gone = makeTask({ title: 'deleted', deletedAt: iso(at(2026, 3, 10, 9)) });
const all = [overdue, dueToday, slotToday, later, nodate, done, gone];
const titles = (list: ReturnType<typeof makeTask>[]) => list.map((t) => t.title);

describe('filters', () => {
  it('open = everything not done or deleted', () => {
    expect(titles(queryTasks(all, q('open'), NOW)).sort()).toEqual(['due today', 'later', 'overdue', 'slot today', 'someday']);
  });
  it('today includes overdue, due today and scheduled today', () => {
    expect(titles(queryTasks(all, q('today'), NOW)).sort()).toEqual(['due today', 'overdue', 'slot today']);
  });
  it('upcoming is after today only', () => {
    expect(titles(queryTasks(all, q('upcoming'), NOW))).toEqual(['later']);
  });
  it('overdue = past deadline and still open', () => {
    expect(titles(queryTasks(all, q('overdue'), NOW))).toEqual(['overdue']);
  });
  it('a deadline later today is not overdue yet', () => {
    expect(titles(queryTasks([dueToday], q('overdue'), NOW))).toEqual([]);
  });
  it('done shows completed tasks, newest first', () => {
    const newer = makeTask({ title: 'newer', completedAt: iso(at(2026, 3, 11, 8)) });
    expect(titles(queryTasks([done, newer], q('done'), NOW))).toEqual(['newer', 'finished']);
  });
  it('never returns deleted tasks', () => {
    for (const f of ['open', 'today', 'upcoming', 'overdue', 'done'] as const) expect(titles(queryTasks(all, q(f), NOW))).not.toContain('deleted');
  });
});

describe('project filter', () => {
  it('filters by project, and null means no project', () => {
    const a = makeTask({ title: 'a', projectId: 'p1' });
    const b = makeTask({ title: 'b', projectId: null });
    expect(titles(queryTasks([a, b], q('open', { projectId: 'p1' }), NOW))).toEqual(['a']);
    expect(titles(queryTasks([a, b], q('open', { projectId: null }), NOW))).toEqual(['b']);
    expect(titles(queryTasks([a, b], q('open'), NOW)).sort()).toEqual(['a', 'b']);
  });
});

describe('search', () => {
  const t = makeTask({ title: 'Write quarterly report', notes: 'send to Finance', category: 'Admin', subtasks: [{ id: 's', title: 'collect numbers', done: false }] });
  it('matches title, notes, category and subtasks, case-insensitively', () => {
    for (const s of ['report', 'FINANCE', 'admin', 'numbers']) expect(matchesSearch(t, s)).toBe(true);
  });
  it('requires every word to match, in any order', () => {
    expect(matchesSearch(t, 'report quarterly')).toBe(true);
    expect(matchesSearch(t, 'report banana')).toBe(false);
  });
  it('blank search matches everything', () => {
    expect(matchesSearch(t, '   ')).toBe(true);
  });
});

describe('sorting', () => {
  it('orders by time, then priority, and puts undated last', () => {
    const urgentLater = makeTask({ title: 'urgent', priority: 'urgent', dueAt: iso(at(2026, 3, 12, 9)) });
    const lowSooner = makeTask({ title: 'low', priority: 'low', dueAt: iso(at(2026, 3, 11, 9)) });
    const sameTimeHigh = makeTask({ title: 'high', priority: 'high', dueAt: iso(at(2026, 3, 12, 9)) });
    const undatedUrgent = makeTask({ title: 'undated', priority: 'urgent' });
    expect(titles(sortTasks([undatedUrgent, sameTimeHigh, urgentLater, lowSooner], 'open'))).toEqual(['low', 'urgent', 'high', 'undated']);
  });
});

describe('filterCounts', () => {
  it('counts each filter', () => {
    expect(filterCounts(all, NOW)).toEqual({ open: 5, today: 3, upcoming: 1, overdue: 1, done: 1 });
  });
});
