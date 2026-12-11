import { Alert, Platform } from 'react-native';

import { tap, toast } from '@/components/ui';
import { getPermissionState, requestPermission } from '@/features/notifications/scheduler';
import { useTimerStore } from '@/store/timerStore';
import type { Task } from '@/types';

function confirmSwitch(from: string, to: string): Promise<boolean> {
  if (Platform.OS === 'web') return Promise.resolve(true);
  return new Promise((resolve) => {
    Alert.alert('Switch timer?', `The timer on “${from}” will stop and a new one starts for “${to}”.`, [
      { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
      { text: 'Switch', onPress: () => resolve(true) },
    ], { cancelable: true, onDismiss: () => resolve(false) });
  });
}

/**
 * Starts the timer for a task (default: its estimated duration). If another task's timer is going,
 * asks first. Also makes sure the phone is allowed to ring when time is up.
 */
export async function startTimerForTask(task: Pick<Task, 'id' | 'title' | 'estimateMin'>, minutes: number = task.estimateMin): Promise<boolean> {
  const { active, start } = useTimerStore.getState();
  if (active && active.taskId !== task.id && active.status !== 'finished') {
    if (!(await confirmSwitch(active.title, task.title))) return false;
  }
  const perm = await getPermissionState();
  if (perm === 'undetermined') await requestPermission();
  const after = await getPermissionState();
  start(task.id, task.title, minutes);
  tap('medium');
  if (after === 'denied') toast.show('Timer started. Notifications are off, so it will not ring if the app is closed.');
  return true;
}

/** Play/pause for one task's row or card: starts, pauses or resumes as appropriate. */
export async function toggleTimerForTask(task: Pick<Task, 'id' | 'title' | 'estimateMin'>): Promise<void> {
  const { active, pause, resume } = useTimerStore.getState();
  if (active && active.taskId === task.id) {
    if (active.status === 'running') pause();
    else if (active.status === 'paused') resume();
    else await startTimerForTask(task);
    tap('light');
    return;
  }
  await startTimerForTask(task);
}
