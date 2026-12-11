import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import { useSettingsStore } from '@/store/settingsStore';
import { selectLiveTasks, useTaskStore } from '@/store/taskStore';

import { TIMER_NOTIFICATION_ID } from '../timer/notify';
import { buildNotificationPlan, planSignature } from './plan';

export const CHANNEL_ID = 'reminders';

const supported = Platform.OS === 'ios' || Platform.OS === 'android';

export type PermissionState = 'granted' | 'denied' | 'undetermined' | 'unsupported';

/** Call once at startup: how to present a notification that arrives while the app is open. */
export function configureNotifications() {
  if (!supported) return;
  Notifications.setNotificationHandler({
    handleNotification: async (n) => ({
      // A finished timer is already shown in the app (bar, haptic, toast), so no banner on top of it.
      shouldShowBanner: n.request.content.data?.kind !== 'timer',
      shouldShowList: true,
      shouldPlaySound: false,
      shouldSetBadge: false,
    }),
  });
}

async function ensureChannel() {
  if (Platform.OS !== 'android') return;
  // Must exist before the Android 13+ permission prompt can appear.
  await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
    name: 'Reminders',
    description: 'Task reminders, deadlines and your daily plan',
    // AndroidImportance is re-exported with `export *`, which import/namespace cannot follow.
    // eslint-disable-next-line import/namespace
    importance: Notifications.AndroidImportance.HIGH,
    lightColor: '#8B5CF6',
  });
}

export async function getPermissionState(): Promise<PermissionState> {
  if (!supported) return 'unsupported';
  try {
    const p = await Notifications.getPermissionsAsync();
    if (p.granted) return 'granted';
    return p.canAskAgain === false || p.status === 'denied' ? (p.canAskAgain ? 'undetermined' : 'denied') : 'undetermined';
  } catch {
    return 'undetermined';
  }
}

/** Asks the OS for permission (shows the system prompt only when it is still allowed to). */
export async function requestPermission(): Promise<PermissionState> {
  if (!supported) return 'unsupported';
  try {
    await ensureChannel();
    const current = await Notifications.getPermissionsAsync();
    if (current.granted) return 'granted';
    if (current.canAskAgain === false) return 'denied';
    const asked = await Notifications.requestPermissionsAsync();
    return asked.granted ? 'granted' : asked.canAskAgain === false ? 'denied' : 'undetermined';
  } catch (e) {
    console.warn('[notifications] permission request failed', e);
    return 'undetermined';
  }
}

/**
 * Cancels the planned reminders but leaves the focus timer's alarm alone. (`cancelAll` would also
 * silently kill a running timer every time the task list changes.)
 */
async function cancelPlanned() {
  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  for (const n of scheduled) {
    if (n.identifier !== TIMER_NOTIFICATION_ID) await Notifications.cancelScheduledNotificationAsync(n.identifier);
  }
}

let lastSignature = '';
let busy: Promise<void> | null = null;
let again = false;

/**
 * Makes the OS-scheduled notifications match the current tasks and preferences.
 * Cheap to call often: it exits early when nothing changed, and overlapping calls are coalesced.
 */
export function syncNotifications(force = false): Promise<void> {
  if (!supported) return Promise.resolve();
  if (busy) {
    again = true;
    return busy;
  }
  busy = run(force).finally(() => {
    busy = null;
    if (again) {
      again = false;
      void syncNotifications();
    }
  });
  return busy;
}

async function run(force: boolean) {
  try {
    const perm = await Notifications.getPermissionsAsync();
    if (!perm.granted) {
      if (lastSignature !== 'none') {
        await cancelPlanned();
        lastSignature = 'none';
      }
      return;
    }
    await ensureChannel();

    const { settings } = useSettingsStore.getState();
    const plan = buildNotificationPlan({
      tasks: selectLiveTasks(useTaskStore.getState()),
      prefs: settings.notifications,
      now: new Date(),
      workDays: settings.workDays,
    });
    const signature = planSignature(plan);
    if (!force && signature === lastSignature) return;

    await cancelPlanned();
    for (const n of plan) {
      await Notifications.scheduleNotificationAsync({
        content: {
          title: n.title,
          body: n.body,
          data: n.taskId ? { taskId: n.taskId } : {},
        },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: n.at, channelId: CHANNEL_ID },
      });
    }
    lastSignature = signature;
  } catch (e) {
    lastSignature = ''; // retry fully next time
    console.warn('[notifications] sync failed', e);
  }
}

/** Removes everything (e.g. on sign-out or account deletion). */
export async function clearAllNotifications() {
  if (!supported) return;
  lastSignature = '';
  try {
    await cancelPlanned();
  } catch {
    /* nothing to clear */
  }
}

/** Keeps notifications in step with edits. Returns an unsubscribe function. */
export function startNotificationService(): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const schedule = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => void syncNotifications(), 800);
  };
  const a = useTaskStore.subscribe((s, prev) => {
    if (s.tasks !== prev.tasks) schedule();
  });
  const b = useSettingsStore.subscribe((s, prev) => {
    if (s.settings.notifications !== prev.settings.notifications || s.settings.workDays !== prev.settings.workDays) schedule();
  });
  void syncNotifications();
  return () => {
    if (timer) clearTimeout(timer);
    a();
    b();
  };
}
