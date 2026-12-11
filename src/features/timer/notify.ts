import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import { formatDuration } from '@/lib/dates';

import { MINUTE_MS, type TimerState } from './timer';

/** One fixed id: there is only ever one timer, and re-scheduling replaces the previous alarm. */
export const TIMER_NOTIFICATION_ID = 'flowtask-timer-end';
export const TIMER_CHANNEL_ID = 'timer';

const supported = Platform.OS === 'ios' || Platform.OS === 'android';

async function ensureChannel() {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync(TIMER_CHANNEL_ID, {
    name: 'Focus timer',
    description: 'Tells you when a task timer is finished',
    // eslint-disable-next-line import/namespace
    importance: Notifications.AndroidImportance.HIGH,
    sound: 'default',
    vibrationPattern: [0, 300, 200, 300],
    lightColor: '#8B5CF6',
  });
}

export async function cancelTimerAlarm() {
  if (!supported) return;
  try {
    await Notifications.cancelScheduledNotificationAsync(TIMER_NOTIFICATION_ID);
  } catch {
    /* nothing scheduled */
  }
}

/**
 * Makes the OS alarm match the timer: a running timer gets one notification at its end time (so it
 * rings even when the app is closed), anything else gets none. Does nothing without permission.
 */
export async function syncTimerAlarm(timer: TimerState | null, now: number = Date.now()) {
  if (!supported) return;
  try {
    await cancelTimerAlarm();
    if (!timer || timer.status !== 'running' || timer.endsAt === null || timer.endsAt <= now) return;
    const perm = await Notifications.getPermissionsAsync();
    if (!perm.granted) return;
    await ensureChannel();
    await Notifications.scheduleNotificationAsync({
      identifier: TIMER_NOTIFICATION_ID,
      content: {
        title: 'Time’s up',
        body: `${timer.title || 'Your task'} · ${formatDuration(Math.max(1, Math.round(timer.totalMs / MINUTE_MS)))} focus session finished`,
        sound: true,
        data: { taskId: timer.taskId, kind: 'timer' },
      },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(timer.endsAt), channelId: TIMER_CHANNEL_ID },
    });
  } catch (e) {
    console.warn('[timer] could not schedule the alarm', e);
  }
}
