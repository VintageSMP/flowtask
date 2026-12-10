import { useEffect, useMemo, useState } from 'react';

import { currentEntitlement, type EntitlementState } from '@/features/billing/entitlements';
import type { PlannerSettings } from '@/features/scheduler/scheduler';
import { usePromoStore } from '@/store/promoStore';
import { useSettingsStore } from '@/store/settingsStore';
import { useTaskStore } from '@/store/taskStore';
import type { Project, Settings, Task } from '@/types';

/** Live (not deleted) tasks. Memoised on the raw record so it is referentially stable between edits. */
export function useTasks(): Task[] {
  const map = useTaskStore((s) => s.tasks);
  return useMemo(() => Object.values(map).filter((t) => !t.deletedAt), [map]);
}

export function useTask(id: string | undefined): Task | undefined {
  return useTaskStore((s) => (id ? s.tasks[id] : undefined));
}

export function useProjects(): Project[] {
  const map = useTaskStore((s) => s.projects);
  return useMemo(
    () =>
      Object.values(map)
        .filter((p) => !p.deletedAt)
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    [map],
  );
}

export function useProjectMap(): Map<string, Project> {
  const projects = useProjects();
  return useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);
}

export function useSettings(): Settings {
  return useSettingsStore((s) => s.settings);
}

export function usePlannerSettings(): PlannerSettings {
  const s = useSettings();
  return useMemo(
    () => ({ workStartMin: s.workStartMin, workEndMin: s.workEndMin, workDays: s.workDays, bufferMin: s.bufferMin }),
    [s.workStartMin, s.workEndMin, s.workDays, s.bufferMin],
  );
}

/**
 * Current time, refreshed every `intervalMs` (default 30 s) so "overdue", "now" markers and
 * "today" roll over without the user doing anything.
 */
export function useNow(intervalMs = 30_000): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

/** The user's plan: free unless a promo code was redeemed (or a billing provider is connected); see features/billing. */
export function useEntitlement(): EntitlementState {
  const promoRedeemed = usePromoStore((s) => s.redeemed !== null);
  return useMemo(() => currentEntitlement(undefined, promoRedeemed), [promoRedeemed]);
}
