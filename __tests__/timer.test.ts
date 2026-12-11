import { EXTEND_MINUTES, MAX_MINUTES, MINUTE_MS, extendTimer, formatClock, pauseTimer, progress, remainingMs, resumeTimer, sanitizeTimer, settle, startTimer } from '@/features/timer/timer';

const T0 = 1_800_000_000_000;

describe('startTimer', () => {
  it('starts running for the requested number of minutes', () => {
    const t = startTimer('a', 'Write', 30, T0);
    expect(t).toMatchObject({ taskId: 'a', status: 'running', totalMs: 30 * MINUTE_MS, endsAt: T0 + 30 * MINUTE_MS });
    expect(remainingMs(t, T0)).toBe(30 * MINUTE_MS);
  });
  it('clamps silly durations', () => {
    expect(startTimer('a', 'x', 0, T0).totalMs).toBe(MINUTE_MS);
    expect(startTimer('a', 'x', -5, T0).totalMs).toBe(MINUTE_MS);
    expect(startTimer('a', 'x', 99999, T0).totalMs).toBe(MAX_MINUTES * MINUTE_MS);
    expect(startTimer('a', 'x', NaN, T0).totalMs).toBe(MINUTE_MS);
  });
});

describe('counting down', () => {
  it('follows the wall clock, so time passing while the app is closed still counts', () => {
    const t = startTimer('a', 'x', 30, T0);
    expect(remainingMs(t, T0 + 10 * MINUTE_MS)).toBe(20 * MINUTE_MS);
    expect(remainingMs(t, T0 + 99 * MINUTE_MS)).toBe(0);
  });
  it('settles into finished exactly when time is up, and not before', () => {
    const t = startTimer('a', 'x', 1, T0);
    expect(settle(t, T0 + MINUTE_MS - 1)).toBe(t);
    const done = settle(t, T0 + MINUTE_MS);
    expect(done).toMatchObject({ status: 'finished', endsAt: null, remainingMs: 0 });
    expect(settle(done, T0 + 5 * MINUTE_MS)).toBe(done);
  });
  it('reports progress from 0 to 1', () => {
    const t = startTimer('a', 'x', 10, T0);
    expect(progress(t, T0)).toBe(0);
    expect(progress(t, T0 + 5 * MINUTE_MS)).toBeCloseTo(0.5);
    expect(progress(t, T0 + 20 * MINUTE_MS)).toBe(1);
  });
});

describe('pause and resume', () => {
  it('freezes the remaining time while paused', () => {
    const p = pauseTimer(startTimer('a', 'x', 30, T0), T0 + 10 * MINUTE_MS);
    expect(p).toMatchObject({ status: 'paused', endsAt: null, remainingMs: 20 * MINUTE_MS });
    expect(remainingMs(p, T0 + 500 * MINUTE_MS)).toBe(20 * MINUTE_MS);
  });
  it('resumes with exactly the time that was left', () => {
    const p = pauseTimer(startTimer('a', 'x', 30, T0), T0 + 10 * MINUTE_MS);
    const r = resumeTimer(p, T0 + 60 * MINUTE_MS);
    expect(r.status).toBe('running');
    expect(r.endsAt).toBe(T0 + 80 * MINUTE_MS);
    expect(remainingMs(r, T0 + 70 * MINUTE_MS)).toBe(10 * MINUTE_MS);
  });
  it('pausing after the time is up finishes instead of pausing at zero', () => {
    expect(pauseTimer(startTimer('a', 'x', 1, T0), T0 + 2 * MINUTE_MS).status).toBe('finished');
  });
  it('ignores pause/resume in the wrong state', () => {
    const t = startTimer('a', 'x', 5, T0);
    expect(resumeTimer(t, T0)).toBe(t);
    const p = pauseTimer(t, T0);
    expect(pauseTimer(p, T0)).toBe(p);
  });
});

describe('extendTimer', () => {
  it('adds time to a running timer', () => {
    const e = extendTimer(startTimer('a', 'x', 10, T0), EXTEND_MINUTES, T0 + 2 * MINUTE_MS);
    expect(e.totalMs).toBe(15 * MINUTE_MS);
    expect(remainingMs(e, T0 + 2 * MINUTE_MS)).toBe(13 * MINUTE_MS);
  });
  it('adds time to a paused timer without starting it', () => {
    const p = pauseTimer(startTimer('a', 'x', 10, T0), T0 + 2 * MINUTE_MS);
    const e = extendTimer(p, 5, T0 + 3 * MINUTE_MS);
    expect(e.status).toBe('paused');
    expect(e.remainingMs).toBe(13 * MINUTE_MS);
  });
  it('restarts a finished timer for the extra minutes', () => {
    const f = settle(startTimer('a', 'x', 1, T0), T0 + 2 * MINUTE_MS);
    const e = extendTimer(f, 5, T0 + 3 * MINUTE_MS);
    expect(e).toMatchObject({ status: 'running', totalMs: 5 * MINUTE_MS, endsAt: T0 + 8 * MINUTE_MS });
  });
  it('never grows past the maximum', () => {
    const e = extendTimer(startTimer('a', 'x', MAX_MINUTES, T0), 60, T0);
    expect(e.totalMs).toBe(MAX_MINUTES * MINUTE_MS);
    expect(remainingMs(e, T0)).toBe(MAX_MINUTES * MINUTE_MS);
  });
});

describe('formatClock', () => {
  it.each([
    [30 * MINUTE_MS, '30:00'],
    [30 * MINUTE_MS - 1, '30:00'],
    [29 * MINUTE_MS + 59_000, '29:59'],
    [5_000, '00:05'],
    [0, '00:00'],
    [-100, '00:00'],
    [60 * MINUTE_MS, '1:00:00'],
    [90 * MINUTE_MS + 5_000, '1:30:05'],
  ])('%d ms -> %s', (ms, text) => expect(formatClock(ms)).toBe(text));
});

describe('sanitizeTimer', () => {
  it('accepts every valid state it produces', () => {
    const running = startTimer('a', 'T', 10, T0);
    const paused = pauseTimer(running, T0 + MINUTE_MS);
    const finished = settle(running, T0 + 99 * MINUTE_MS);
    for (const t of [running, paused, finished]) expect(sanitizeTimer(JSON.parse(JSON.stringify(t)))).toEqual(t);
  });
  it.each([
    ['null', null],
    ['string', 'x'],
    ['no task', { status: 'running', totalMs: 1000, startedAt: 1, endsAt: 5 }],
    ['bad status', { taskId: 'a', status: 'bogus', totalMs: 1000, startedAt: 1 }],
    ['zero length', { taskId: 'a', status: 'paused', totalMs: 0, startedAt: 1 }],
    ['running without end', { taskId: 'a', status: 'running', totalMs: 1000, startedAt: 1 }],
    ['NaN', { taskId: 'a', status: 'paused', totalMs: NaN, startedAt: 1 }],
  ])('rejects %s', (_n, raw) => expect(sanitizeTimer(raw)).toBeNull());
  it('caps absurd values', () => {
    const t = sanitizeTimer({ taskId: 'a', status: 'paused', totalMs: 1e15, remainingMs: 1e15, startedAt: 1 });
    expect(t?.totalMs).toBe(MAX_MINUTES * MINUTE_MS);
    expect(t?.remainingMs).toBe(MAX_MINUTES * MINUTE_MS);
  });
});
