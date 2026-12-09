import { useSettingsStore } from '@/store/settingsStore';
import { useTaskStore, type Cursor } from '@/store/taskStore';
import type { Settings } from '@/types';

import { projectToRow, rowToProject, rowToSettings, rowToTask, taskToRow, type ProjectRow, type SettingsRow, type TaskRow } from './mapping';

/**
 * Offline-first sync.
 *
 * The device is the source of truth while offline: every edit lands in the local store and
 * is flagged `dirty`. A sync run is:
 *   1. pull changes newer than our cursor and merge them (last write wins by `updatedAt`)
 *   2. push every record that is still dirty (projects first, tasks reference them)
 *   3. settings: same pull-then-push
 * Deletes are tombstones (`deletedAt`) so they propagate like any other edit.
 */

/** Everything the engine needs from the backend. Implemented for Supabase, faked in tests. */
export interface RemoteAPI {
  /** Rows ordered by (server_updated_at, id) strictly after `cursor`, at most `limit`. */
  fetchProjects(cursor: Cursor | null, limit: number): Promise<ProjectRow[]>;
  fetchTasks(cursor: Cursor | null, limit: number): Promise<TaskRow[]>;
  upsertProjects(rows: ProjectRow[]): Promise<void>;
  upsertTasks(rows: TaskRow[]): Promise<void>;
  fetchSettings(): Promise<SettingsRow | null>;
  upsertSettings(userId: string, settings: Settings): Promise<void>;
}

export interface SyncReport {
  pulled: number;
  pushed: number;
}

export const PAGE_SIZE = 500;
const PUSH_BATCH = 200;
const TOMBSTONE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const EPOCH = new Date(0).toISOString();

function cursorOf(row: { id: string; server_updated_at?: string }): Cursor | null {
  return row.server_updated_at ? { at: row.server_updated_at, id: row.id } : null;
}

export async function syncOnce(remote: RemoteAPI, userId: string): Promise<SyncReport> {
  let pulled = 0;
  let pushed = 0;

  // --- who owns the data on this device? ---
  if (useTaskStore.getState().ownerId && useTaskStore.getState().ownerId !== userId) {
    // A different account signed in: never mix with, or upload, someone else's data.
    useTaskStore.getState().resetData();
    useSettingsStore.getState().reset();
  }
  if (useTaskStore.getState().ownerId !== userId) {
    const hadGuestData = useTaskStore.getState().ownerId === null;
    useTaskStore.getState().setOwner(userId);
    if (hadGuestData) useTaskStore.getState().markAllDirty(); // adopt local (guest) data into the account
  }

  // --- pull ---
  for (;;) {
    const rows = await remote.fetchProjects(useTaskStore.getState().cursors.projects, PAGE_SIZE);
    if (rows.length === 0) break;
    useTaskStore.getState().applyRemote({ projects: rows.map(rowToProject) });
    pulled += rows.length;
    const next = cursorOf(rows[rows.length - 1]);
    if (!next) break;
    useTaskStore.getState().setCursors({ projects: next });
    if (rows.length < PAGE_SIZE) break;
  }
  for (;;) {
    const rows = await remote.fetchTasks(useTaskStore.getState().cursors.tasks, PAGE_SIZE);
    if (rows.length === 0) break;
    useTaskStore.getState().applyRemote({ tasks: rows.map(rowToTask) });
    pulled += rows.length;
    const next = cursorOf(rows[rows.length - 1]);
    if (!next) break;
    useTaskStore.getState().setCursors({ tasks: next });
    if (rows.length < PAGE_SIZE) break;
  }

  // --- push (snapshot first, so edits made while uploading stay dirty) ---
  const state = useTaskStore.getState();
  const dirtyProjects = Object.values(state.projects).filter((p) => p.dirty);
  const dirtyTasks = Object.values(state.tasks).filter((t) => t.dirty);

  for (let i = 0; i < dirtyProjects.length; i += PUSH_BATCH) {
    const batch = dirtyProjects.slice(i, i + PUSH_BATCH);
    await remote.upsertProjects(batch.map((p) => projectToRow(p, userId)));
    useTaskStore.getState().markSynced({ tasks: {}, projects: Object.fromEntries(batch.map((p) => [p.id, p.updatedAt])) });
    pushed += batch.length;
  }
  for (let i = 0; i < dirtyTasks.length; i += PUSH_BATCH) {
    const batch = dirtyTasks.slice(i, i + PUSH_BATCH);
    await remote.upsertTasks(batch.map((t) => taskToRow(t, userId)));
    useTaskStore.getState().markSynced({ tasks: Object.fromEntries(batch.map((t) => [t.id, t.updatedAt])), projects: {} });
    pushed += batch.length;
  }

  // --- settings ---
  const remoteRow = await remote.fetchSettings();
  const remoteSettings = remoteRow ? rowToSettings(remoteRow) : null;
  const local = useSettingsStore.getState();
  if (remoteSettings && remoteSettings.updatedAt > local.settings.updatedAt) {
    local.applyRemote(remoteSettings);
    pulled += 1;
  } else if (local.dirty) {
    const snapshot = useSettingsStore.getState().settings;
    await remote.upsertSettings(userId, snapshot);
    useSettingsStore.getState().markSynced(snapshot.updatedAt);
    pushed += 1;
  }

  useTaskStore.getState().purgeTombstones(TOMBSTONE_TTL_MS);
  return { pulled, pushed };
}

export { EPOCH };
