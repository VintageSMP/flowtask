import * as Notifications from 'expo-notifications';

import { syncNotifications } from '@/features/notifications/scheduler';
import { TIMER_NOTIFICATION_ID } from '@/features/timer/notify';
import { startTimerService } from '@/features/timer/service';
import { MINUTE_MS } from '@/features/timer/timer';
import { useTaskStore } from '@/store/taskStore';
import { useTimerStore } from '@/store/timerStore';

import { makeTask } from './helpers';

jest.mock('expo-notifications', () => ({
  getPermissionsAsync: jest.fn(async () => ({ granted: true, canAskAgain: true, status: 'granted' })),
  cancelScheduledNotificationAsync: jest.fn(async () => undefined),
  cancelAllScheduledNotificationsAsync: jest.fn(async () => undefined),
  scheduleNotificationAsync: jest.fn(async () => 'id'),
  setNotificationChannelAsync: jest.fn(async () => undefined),
  getAllScheduledNotificationsAsync: jest.fn(async () => []),
  setNotificationHandler: jest.fn(),
  AndroidImportance: { HIGH: 4 },
  SchedulableTriggerInputTypes: { DATE: 'date' },
}));

const N = Notifications as unknown as Record<string, jest.Mock>;
const T0 = new Date('2026-12-12T10:00:00.000Z').getTime();

const flush = () => jest.advanceTimersByTimeAsync(0);
const scheduleCalls = () => N.scheduleNotificationAsync.mock.calls.map((c) => c[0]);

beforeEach(() => {
  jest.useFakeTimers();
  jest.setSystemTime(T0);
  Object.values(N).forEach((f) => f.mockClear?.());
  N.getPermissionsAsync.mockImplementation(async () => ({ granted: true, canAskAgain: true, status: 'granted' }));
  N.getAllScheduledNotificationsAsync.mockImplementation(async () => []);
  useTaskStore.getState().resetData();
  useTaskStore.setState({ hydrated: true, tasks: { a: makeTask({ id: 'a', title: 'Write report' }), b: makeTask({ id: 'b', title: 'Other' }) } });
  useTimerStore.setState({ active: null });
});
afterEach(() => jest.useRealTimers());

describe('timer store', () => {
  it('runs through start, pause, resume, extend and stop', () => {
    const s = useTimerStore.getState();
    s.start('a', 'Write report', 30, T0);
    expect(useTimerStore.getState().active).toMatchObject({ taskId: 'a', status: 'running', endsAt: T0 + 30 * MINUTE_MS });
    s.pause(T0 + 10 * MINUTE_MS);
    expect(useTimerStore.getState().active).toMatchObject({ status: 'paused', remainingMs: 20 * MINUTE_MS });
    s.resume(T0 + 20 * MINUTE_MS);
    expect(useTimerStore.getState().active?.endsAt).toBe(T0 + 40 * MINUTE_MS);
    s.extend(5, T0 + 21 * MINUTE_MS);
    expect(useTimerStore.getState().active?.endsAt).toBe(T0 + 45 * MINUTE_MS);
    s.stop();
    expect(useTimerStore.getState().active).toBeNull();
  });

  it('starting another task replaces the timer', () => {
    useTimerStore.getState().start('a', 'A', 10, T0);
    useTimerStore.getState().start('b', 'B', 5, T0);
    expect(useTimerStore.getState().active).toMatchObject({ taskId: 'b', totalMs: 5 * MINUTE_MS });
  });

  it('settle only changes a timer whose time is up', () => {
    useTimerStore.getState().start('a', 'A', 1, T0);
    const before = useTimerStore.getState().active;
    useTimerStore.getState().settle(T0 + 1000);
    expect(useTimerStore.getState().active).toBe(before);
    useTimerStore.getState().settle(T0 + MINUTE_MS);
    expect(useTimerStore.getState().active?.status).toBe('finished');
  });

  it('turns damaged stored data into "no timer" instead of crashing', () => {
    const merge = useTimerStore.persist.getOptions().merge!;
    const cur = useTimerStore.getState();
    expect(merge({ active: 'garbage' }, cur).active).toBeNull();
    expect(merge({ active: { taskId: 'a', status: 'nope' } }, cur).active).toBeNull();
    expect(merge(undefined, cur).active).toBeNull();
    const good = { taskId: 'a', title: 'x', status: 'paused', totalMs: 60000, endsAt: null, remainingMs: 30000, startedAt: T0 };
    expect(merge({ active: good }, cur).active).toEqual(good);
  });
});

describe('timer service: the OS alarm', () => {
  it('schedules one alarm at the end time, with the task attached', async () => {
    const stop = startTimerService();
    useTimerStore.getState().start('a', 'Write report', 30, T0);
    await flush();
    const calls = scheduleCalls();
    expect(calls).toHaveLength(1);
    expect(calls[0].identifier).toBe(TIMER_NOTIFICATION_ID);
    expect(calls[0].content.data).toEqual({ taskId: 'a', kind: 'timer' });
    expect(calls[0].trigger.date).toEqual(new Date(T0 + 30 * MINUTE_MS));
    stop();
  });

  it('cancels the alarm when paused and sets a new one with the right time on resume', async () => {
    const stop = startTimerService();
    useTimerStore.getState().start('a', 'Write report', 30, T0);
    await flush();
    N.scheduleNotificationAsync.mockClear();
    N.cancelScheduledNotificationAsync.mockClear();

    jest.setSystemTime(T0 + 10 * MINUTE_MS);
    useTimerStore.getState().pause();
    await flush();
    expect(N.cancelScheduledNotificationAsync).toHaveBeenCalledWith(TIMER_NOTIFICATION_ID);
    expect(N.scheduleNotificationAsync).not.toHaveBeenCalled();

    jest.setSystemTime(T0 + 60 * MINUTE_MS);
    useTimerStore.getState().resume();
    await flush();
    expect(scheduleCalls()[0].trigger.date).toEqual(new Date(T0 + 80 * MINUTE_MS));
    stop();
  });

  it('moves the alarm when time is added, and removes it on stop', async () => {
    const stop = startTimerService();
    useTimerStore.getState().start('a', 'Write report', 10, T0);
    await flush();
    N.scheduleNotificationAsync.mockClear();
    useTimerStore.getState().extend(5);
    await flush();
    expect(scheduleCalls()[0].trigger.date).toEqual(new Date(T0 + 15 * MINUTE_MS));
    N.cancelScheduledNotificationAsync.mockClear();
    useTimerStore.getState().stop();
    await flush();
    expect(N.cancelScheduledNotificationAsync).toHaveBeenCalledWith(TIMER_NOTIFICATION_ID);
    stop();
  });

  it('does not schedule without notification permission, but the timer still runs', async () => {
    N.getPermissionsAsync.mockImplementation(async () => ({ granted: false, canAskAgain: false, status: 'denied' }));
    const stop = startTimerService();
    useTimerStore.getState().start('a', 'Write report', 5, T0);
    await flush();
    expect(N.scheduleNotificationAsync).not.toHaveBeenCalled();
    expect(useTimerStore.getState().active?.status).toBe('running');
    stop();
  });
});

describe('timer service: finishing', () => {
  it('finishes exactly when time is up and reports it once', async () => {
    const onFinished = jest.fn();
    const stop = startTimerService({ onFinished });
    useTimerStore.getState().start('a', 'Write report', 1, T0);
    await jest.advanceTimersByTimeAsync(MINUTE_MS - 500);
    expect(useTimerStore.getState().active?.status).toBe('running');
    expect(onFinished).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(1000);
    expect(useTimerStore.getState().active?.status).toBe('finished');
    expect(onFinished).toHaveBeenCalledTimes(1);
    expect(onFinished.mock.calls[0][0]).toMatchObject({ taskId: 'a', title: 'Write report' });
    await jest.advanceTimersByTimeAsync(5 * MINUTE_MS);
    expect(onFinished).toHaveBeenCalledTimes(1);
    stop();
  });

  it('a timer restored after the time ran out while the app was closed is just finished (no false alert)', async () => {
    const onFinished = jest.fn();
    useTimerStore.setState({ active: { taskId: 'a', title: 'Write report', status: 'running', totalMs: MINUTE_MS, endsAt: T0 - 5 * MINUTE_MS, remainingMs: MINUTE_MS, startedAt: T0 - 6 * MINUTE_MS } });
    const stop = startTimerService({ onFinished });
    await flush();
    expect(useTimerStore.getState().active?.status).toBe('finished');
    expect(onFinished).not.toHaveBeenCalled();
    expect(N.scheduleNotificationAsync).not.toHaveBeenCalled();
    stop();
  });

  it('re-schedules the alarm for a restored timer that is still running', async () => {
    useTimerStore.setState({ active: { taskId: 'a', title: 'Write report', status: 'running', totalMs: 30 * MINUTE_MS, endsAt: T0 + 12 * MINUTE_MS, remainingMs: 30 * MINUTE_MS, startedAt: T0 - 18 * MINUTE_MS } });
    const stop = startTimerService();
    await flush();
    expect(scheduleCalls()[0].trigger.date).toEqual(new Date(T0 + 12 * MINUTE_MS));
    stop();
  });
});

describe('timer service: the task behind the timer', () => {
  it('stops when the task is completed', async () => {
    const stop = startTimerService();
    useTimerStore.getState().start('a', 'Write report', 30, T0);
    await flush();
    useTaskStore.getState().toggleTask('a');
    await flush();
    expect(useTimerStore.getState().active).toBeNull();
    expect(N.cancelScheduledNotificationAsync).toHaveBeenCalledWith(TIMER_NOTIFICATION_ID);
    stop();
  });

  it('stops when the task is deleted', async () => {
    const stop = startTimerService();
    useTimerStore.getState().start('a', 'Write report', 30, T0);
    useTaskStore.getState().deleteTask('a');
    await flush();
    expect(useTimerStore.getState().active).toBeNull();
    stop();
  });

  it('keeps going when a different task changes', async () => {
    const stop = startTimerService();
    useTimerStore.getState().start('a', 'Write report', 30, T0);
    useTaskStore.getState().toggleTask('b');
    await flush();
    expect(useTimerStore.getState().active?.taskId).toBe('a');
    stop();
  });

  it('does not judge the task before storage has loaded', async () => {
    useTaskStore.setState({ hydrated: false, tasks: {} });
    useTimerStore.setState({ active: { taskId: 'a', title: 'x', status: 'paused', totalMs: MINUTE_MS, endsAt: null, remainingMs: MINUTE_MS, startedAt: T0 } });
    const stop = startTimerService();
    await flush();
    expect(useTimerStore.getState().active).not.toBeNull();
    stop();
  });

  it('drops a restored timer whose task no longer exists once tasks are loaded', async () => {
    useTaskStore.setState({ tasks: {} });
    useTimerStore.setState({ active: { taskId: 'ghost', title: 'x', status: 'paused', totalMs: MINUTE_MS, endsAt: null, remainingMs: MINUTE_MS, startedAt: T0 } });
    const stop = startTimerService();
    await flush();
    expect(useTimerStore.getState().active).toBeNull();
    stop();
  });
});

describe('reminders no longer wipe the timer alarm', () => {
  it('leaves the timer notification alone when the reminder plan is rebuilt', async () => {
    N.getAllScheduledNotificationsAsync.mockImplementation(async () => [{ identifier: TIMER_NOTIFICATION_ID }, { identifier: 'reminder-1' }, { identifier: 'reminder-2' }]);
    await syncNotifications(true);
    const cancelled = N.cancelScheduledNotificationAsync.mock.calls.map((c) => c[0]);
    expect(cancelled).toEqual(expect.arrayContaining(['reminder-1', 'reminder-2']));
    expect(cancelled).not.toContain(TIMER_NOTIFICATION_ID);
    expect(N.cancelAllScheduledNotificationsAsync).not.toHaveBeenCalled();
  });
});
