import { useEffect, useState } from 'react';

import { progress as progressOf, remainingMs, type TimerState } from '@/features/timer/timer';
import { useTimerStore } from '@/store/timerStore';

export interface TimerView {
  timer: TimerState | null;
  remainingMs: number;
  /** 0..1 */
  progress: number;
}

/** The active timer with a live clock: re-renders every second, but only while it is running. */
export function useActiveTimer(): TimerView {
  const timer = useTimerStore((s) => s.active);
  const [now, setNow] = useState(() => Date.now());
  const running = timer?.status === 'running';
  useEffect(() => {
    // Refresh straight away (deferred one tick) so a just-started or just-resumed timer never shows a stale clock.
    const first = setTimeout(() => setNow(Date.now()), 0);
    if (!running) return () => clearTimeout(first);
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, [running, timer?.endsAt, timer?.remainingMs]);
  if (!timer) return { timer: null, remainingMs: 0, progress: 0 };
  return { timer, remainingMs: remainingMs(timer, now), progress: progressOf(timer, now) };
}

/** Extra bottom space screens need while the timer bar is showing above the tab bar. */
export const TIMER_BAR_SPACE = 76;
export function useTimerInset(): number {
  return useTimerStore((s) => (s.active ? TIMER_BAR_SPACE : 0));
}
