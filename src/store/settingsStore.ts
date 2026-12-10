import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import { dataStorage } from '@/lib/storage';
import type { NotificationPrefs, Settings } from '@/types';

export const DEFAULT_NOTIFICATIONS: NotificationPrefs = {
  taskReminders: true,
  deadlineReminders: true,
  deadlineLeadMin: 60,
  dailyPlan: true,
  dailyPlanTimeMin: 8 * 60,
};

export function defaultSettings(): Settings {
  return {
    displayName: '',
    themeMode: 'dark',
    accentId: 'violet',
    workStartMin: 9 * 60,
    workEndMin: 17 * 60,
    workDays: [1, 2, 3, 4, 5],
    bufferMin: 10,
    weekStart: 1,
    notifications: { ...DEFAULT_NOTIFICATIONS },
    updatedAt: new Date(0).toISOString(),
  };
}

/** Clamp / repair values so bad input or old data can never break the planner. */
export function sanitizeSettings(s: Partial<Settings>): Settings {
  const d = defaultSettings();
  const merged: Settings = { ...d, ...s, notifications: { ...d.notifications, ...(s.notifications ?? {}) } };
  const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(n)));
  merged.workStartMin = clamp(merged.workStartMin, 0, 23 * 60 + 30);
  merged.workEndMin = clamp(merged.workEndMin, 30, 24 * 60);
  if (merged.workEndMin <= merged.workStartMin) merged.workEndMin = Math.min(24 * 60, merged.workStartMin + 60);
  merged.bufferMin = clamp(merged.bufferMin, 0, 60);
  merged.workDays = Array.from(new Set(merged.workDays.filter((x) => Number.isInteger(x) && x >= 0 && x <= 6))).sort();
  merged.weekStart = merged.weekStart === 0 ? 0 : 1;
  merged.notifications.dailyPlanTimeMin = clamp(merged.notifications.dailyPlanTimeMin, 0, 24 * 60 - 1);
  merged.notifications.deadlineLeadMin = clamp(merged.notifications.deadlineLeadMin, 0, 7 * 24 * 60);
  return merged;
}

interface SettingsState {
  settings: Settings;
  /** True when local changes have not been uploaded yet. */
  dirty: boolean;
  hydrated: boolean;
  update: (patch: Partial<Omit<Settings, 'notifications' | 'updatedAt'>>) => void;
  updateNotifications: (patch: Partial<NotificationPrefs>) => void;
  /** Apply settings from a backup file, only when they are newer than what is on this device. */
  importSettings: (incoming: Settings) => boolean;
  /** Used by sync: replace from the server without marking dirty. */
  applyRemote: (remote: Settings) => void;
  markSynced: (updatedAt: string) => void;
  reset: () => void;
}

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set, get) => ({
      settings: defaultSettings(),
      dirty: false,
      hydrated: false,
      update: (patch) =>
        set({
          settings: sanitizeSettings({ ...get().settings, ...patch, updatedAt: new Date().toISOString() }),
          dirty: true,
        }),
      updateNotifications: (patch) => {
        const cur = get().settings;
        set({
          settings: sanitizeSettings({
            ...cur,
            notifications: { ...cur.notifications, ...patch },
            updatedAt: new Date().toISOString(),
          }),
          dirty: true,
        });
      },
      importSettings: (incoming) => {
        if (incoming.updatedAt <= get().settings.updatedAt) return false;
        set({ settings: sanitizeSettings(incoming), dirty: true });
        return true;
      },
      applyRemote: (remote) => set({ settings: sanitizeSettings(remote), dirty: false }),
      markSynced: (updatedAt) => {
        if (get().settings.updatedAt === updatedAt) set({ dirty: false });
      },
      reset: () => set({ settings: defaultSettings(), dirty: false }),
    }),
    {
      name: 'flowtask.settings.v1',
      version: 1,
      storage: createJSONStorage(() => dataStorage),
      partialize: (s) => ({ settings: s.settings, dirty: s.dirty }),
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<SettingsState>;
        return { ...current, settings: sanitizeSettings(p.settings ?? current.settings), dirty: p.dirty ?? false };
      },
      onRehydrateStorage: () => () => {
        useSettingsStore.setState({ hydrated: true });
      },
    },
  ),
);
