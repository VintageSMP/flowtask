import NetInfo from '@react-native-community/netinfo';
import { AppState } from 'react-native';
import { create } from 'zustand';

import { isSupabaseConfigured } from '@/lib/env';
import { dataStorage } from '@/lib/storage';
import { supabase } from '@/lib/supabase';
import { useAuthStore } from '@/store/authStore';
import { useSettingsStore } from '@/store/settingsStore';
import { selectDirtyCount, useTaskStore } from '@/store/taskStore';

import { syncOnce, type RemoteAPI } from './engine';
import { createSupabaseRemote } from './supabaseRemote';

export type SyncStatus = 'disabled' | 'idle' | 'syncing' | 'offline' | 'error';

interface SyncState {
  status: SyncStatus;
  lastSyncedAt: string | null;
  lastError: string | null;
  set: (p: Partial<Omit<SyncState, 'set'>>) => void;
}

export const useSyncStore = create<SyncState>((set) => ({
  status: isSupabaseConfigured ? 'idle' : 'disabled',
  lastSyncedAt: null,
  lastError: null,
  set: (p) => set(p),
}));

let running: Promise<void> | null = null;
let rerun = false;
let remoteOverride: RemoteAPI | null = null;

/** Test hook. */
export function __setRemoteForTests(remote: RemoteAPI | null) {
  remoteOverride = remote;
}

async function isOnline(): Promise<boolean> {
  try {
    const s = await NetInfo.fetch();
    return s.isConnected !== false && s.isInternetReachable !== false;
  } catch {
    return true;
  }
}

function describeError(e: unknown): string {
  const msg = (e as { message?: string })?.message ?? '';
  if (/network|fetch|timeout/i.test(msg)) return 'Could not reach the server. Your changes are saved on this device and will sync later.';
  if (/jwt|token|auth/i.test(msg)) return 'Your session expired. Please sign in again.';
  return 'Sync failed. Your changes are safe on this device; we will retry.';
}

/**
 * Runs a sync if the user is signed in. Overlapping requests are coalesced: if one is
 * already running, exactly one more run is queued afterwards to pick up newer edits.
 */
export function requestSync(): Promise<void> {
  if (running) {
    rerun = true;
    return running;
  }
  // `running` is cleared from `.finally` (always asynchronous, so it runs after this assignment).
  // Clearing it from a try/finally inside the async body breaks when the body returns before
  // its first `await`: the flag would be cleared first and then overwritten, and stay set forever.
  running = runSyncLoop().finally(() => {
    running = null;
  });
  return running;
}

async function runSyncLoop(): Promise<void> {
  do {
    rerun = false;
    const { user } = useAuthStore.getState();
    const remote = remoteOverride ?? (supabase ? createSupabaseRemote(supabase) : null);
    if (!remote || !user) {
      useSyncStore.getState().set({ status: remote ? 'idle' : 'disabled' });
      return;
    }
    if (!(await isOnline())) {
      useSyncStore.getState().set({ status: 'offline' });
      return;
    }
    useSyncStore.getState().set({ status: 'syncing', lastError: null });
    try {
      await syncOnce(remote, user.id);
      useSyncStore.getState().set({ status: 'idle', lastSyncedAt: new Date().toISOString(), lastError: null });
      await dataStorage.flush();
    } catch (e) {
      console.warn('[sync] failed', e);
      useSyncStore.getState().set({ status: 'error', lastError: describeError(e) });
      return;
    }
  } while (rerun);
}

/**
 * Wires up the automatic triggers: sign-in, app returning to the foreground, connectivity
 * coming back, and (debounced) any local edit. Returns a cleanup function.
 */
export function startSyncService(): () => void {
  let debounce: ReturnType<typeof setTimeout> | null = null;
  const schedule = (ms = 2500) => {
    if (debounce) clearTimeout(debounce);
    debounce = setTimeout(() => void requestSync(), ms);
  };

  const unsubTasks = useTaskStore.subscribe((s, prev) => {
    if (s.tasks !== prev.tasks || s.projects !== prev.projects) {
      if (selectDirtyCount(s) > 0) schedule();
    }
  });
  const unsubSettings = useSettingsStore.subscribe((s, prev) => {
    if (s.dirty && s.settings !== prev.settings) schedule();
  });
  const unsubAuth = useAuthStore.subscribe((s, prev) => {
    if (s.user?.id !== prev.user?.id && s.user) void requestSync();
  });
  const appSub = AppState.addEventListener('change', (state) => {
    if (state === 'active') void requestSync();
    else void dataStorage.flush();
  });
  let wasOffline = false;
  const netUnsub = NetInfo.addEventListener((s) => {
    const online = s.isConnected !== false && s.isInternetReachable !== false;
    if (online && wasOffline) void requestSync();
    wasOffline = !online;
  });

  void requestSync();

  return () => {
    if (debounce) clearTimeout(debounce);
    unsubTasks();
    unsubSettings();
    unsubAuth();
    appSub.remove();
    netUnsub();
  };
}
