import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import { EXTEND_MINUTES, extendTimer, pauseTimer, resumeTimer, sanitizeTimer, settle, startTimer, type TimerState } from '@/features/timer/timer';
import { dataStorage } from '@/lib/storage';

/**
 * The one active focus timer. Local to this device on purpose: it is not synced or backed up,
 * and it holds only a task id, a title and timestamps.
 */
interface TimerStore {
  active: TimerState | null;
  start: (taskId: string, title: string, minutes: number, now?: number) => void;
  pause: (now?: number) => void;
  resume: (now?: number) => void;
  extend: (minutes?: number, now?: number) => void;
  /** Moves a running timer whose time is up to `finished`. Safe to call any time. */
  settle: (now?: number) => void;
  /** Stops and forgets the timer (also used to dismiss a finished one). */
  stop: () => void;
}

export const useTimerStore = create<TimerStore>()(
  persist(
    (set, get) => ({
      active: null,
      start: (taskId, title, minutes, now = Date.now()) => set({ active: startTimer(taskId, title, minutes, now) }),
      pause: (now = Date.now()) => {
        const a = get().active;
        if (a) set({ active: pauseTimer(a, now) });
      },
      resume: (now = Date.now()) => {
        const a = get().active;
        if (a) set({ active: resumeTimer(a, now) });
      },
      extend: (minutes = EXTEND_MINUTES, now = Date.now()) => {
        const a = get().active;
        if (a) set({ active: extendTimer(a, minutes, now) });
      },
      settle: (now = Date.now()) => {
        const a = get().active;
        if (!a) return;
        const next = settle(a, now);
        if (next !== a) set({ active: next });
      },
      stop: () => set({ active: null }),
    }),
    {
      name: 'flowtask.timer.v1',
      version: 1,
      storage: createJSONStorage(() => dataStorage),
      partialize: (s) => ({ active: s.active }),
      // Never trust stored bytes: a damaged value becomes "no timer" instead of a crash.
      merge: (persisted, current) => ({ ...current, active: sanitizeTimer((persisted as { active?: unknown } | undefined)?.active) }),
    },
  ),
);
