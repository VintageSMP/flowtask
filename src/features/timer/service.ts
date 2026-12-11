import { AppState } from 'react-native';

import { selectLiveTasks, useTaskStore } from '@/store/taskStore';
import { useTimerStore } from '@/store/timerStore';

import { syncTimerAlarm } from './notify';
import { remainingMs, type TimerState } from './timer';

/** How soon after its end time a timer must settle to count as "just finished". */
const LIVE_FINISH_WINDOW_MS = 10_000;

/**
 * Keeps everything around the timer in step with it: the OS alarm, the moment it finishes,
 * and stopping it when its task is completed or deleted. `onFinished` runs when time runs out while
 * the app is open (the UI layer uses it for a haptic and a toast). Returns a function that stops it.
 */
export function startTimerService(opts: { onFinished?: (timer: TimerState) => void } = {}): () => void {
  let finishTimer: ReturnType<typeof setTimeout> | null = null;

  const reconcile = () => {
    if (finishTimer) {
      clearTimeout(finishTimer);
      finishTimer = null;
    }
    const { active, settle } = useTimerStore.getState();
    if (!active) {
      void syncTimerAlarm(null);
      return;
    }
    // Time may have run out while the app was closed or asleep.
    settle();
    const now = Date.now();
    const current = useTimerStore.getState().active;
    if (current?.status === 'running') {
      finishTimer = setTimeout(() => useTimerStore.getState().settle(), remainingMs(current, now) + 30);
    }
    void syncTimerAlarm(current);
  };

  // Stop when the task is no longer something you can work on.
  const dropIfTaskGone = () => {
    const { active, stop } = useTimerStore.getState();
    if (!active) return;
    // Until the tasks have loaded from storage, "not found" would be a false alarm.
    if (!useTaskStore.getState().hydrated) return;
    const task = selectLiveTasks(useTaskStore.getState()).find((t) => t.id === active.taskId);
    if (!task || task.completedAt) stop();
  };

  const unTimer = useTimerStore.subscribe((s, prev) => {
    if (s.active === prev.active) return;
    // "Time is up" while the app is open: tell the person right away. A timer that ran out while the
    // app was closed or asleep was already announced by the OS notification, so it just shows as finished.
    if (prev.active?.status === 'running' && s.active?.status === 'finished' && prev.active.taskId === s.active.taskId) {
      const endedAgo = Date.now() - (prev.active.endsAt ?? 0);
      if (endedAgo < LIVE_FINISH_WINDOW_MS) opts.onFinished?.(s.active);
    }
    dropIfTaskGone();
    reconcile();
  });
  const unTasks = useTaskStore.subscribe((s, prev) => {
    if (s.tasks !== prev.tasks) dropIfTaskGone();
  });
  const appSub = AppState.addEventListener('change', (state) => {
    if (state === 'active') reconcile();
  });

  // Catch up on launch (restored state, time passed while closed). Wait for storage to load first.
  const boot = () => {
    dropIfTaskGone();
    reconcile();
  };
  const unHydrate = useTaskStore.persist?.onFinishHydration?.(boot);
  if (useTaskStore.getState().hydrated) boot();

  return () => {
    if (finishTimer) clearTimeout(finishTimer);
    unTimer();
    unTasks();
    appSub?.remove();
    unHydrate?.();
  };
}
