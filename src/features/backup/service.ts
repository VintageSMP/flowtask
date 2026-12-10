import { AppState } from 'react-native';

import { useBackupStore } from '@/store/backupStore';
import { useSettingsStore } from '@/store/settingsStore';
import { selectLiveProjects, selectLiveTasks, useTaskStore, type ImportCounts } from '@/store/taskStore';

import { BACKUP_FILE_NAME, parseBackup, serializeBackup } from './backup';

/**
 * Keeps a copy of the user's data in a folder OUTSIDE the app (chosen once), so it survives
 * uninstalling. Android deletes an app's private storage on uninstall, but not files in a shared
 * folder. On a fresh install the user points the app at that file/folder and everything returns.
 *
 * The file layer is injected (`BackupFs`) so the logic below is unit-tested without a device.
 */

export interface BackupFs {
  /** Let the user pick a folder. null = cancelled. */
  pickFolder(): Promise<{ uri: string; name: string } | null>;
  /** Text of the backup file in the folder, or null when there is none. */
  readBackup(folderUri: string): Promise<string | null>;
  /** Create or fully overwrite (truncate) the backup file. */
  writeBackup(folderUri: string, content: string): Promise<void>;
  /** Let the user pick a backup file. null = cancelled. */
  pickFile(): Promise<string | null>;
}

export type SaveResult = { ok: true; skipped?: 'empty' | 'unchanged' | 'no-folder' } | { ok: false; message: string };
export type SetupResult = { ok: true; restored: ImportCounts | null } | { ok: false; cancelled?: boolean; message: string };
export type RestoreResult = { ok: true; counts: ImportCounts; skipped: number } | { ok: false; cancelled?: boolean; message: string };

export const AUTOSAVE_DELAY_MS = 4000;

function describeError(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  if (/permission|denied|not found|no such|doesn.?t exist|unable to open|not accessible/i.test(msg)) {
    return 'FlowTask can no longer reach the backup folder. Choose the folder again.';
  }
  return 'The backup could not be saved. It will be retried after your next change.';
}

export function createBackupService(fs: BackupFs, now: () => Date = () => new Date()) {
  let queue: Promise<unknown> = Promise.resolve();
  let lastSignature: string | null = null;

  const readState = () => {
    const tasks = selectLiveTasks(useTaskStore.getState());
    const projects = selectLiveProjects(useTaskStore.getState());
    return { tasks, projects, settings: useSettingsStore.getState().settings };
  };

  const signature = () => {
    const { tasks, projects, settings } = readState();
    let latest = settings.updatedAt;
    for (const t of tasks) if (t.updatedAt > latest) latest = t.updatedAt;
    for (const p of projects) if (p.updatedAt > latest) latest = p.updatedAt;
    return `${tasks.length}|${projects.length}|${latest}`;
  };

  /** Writes the backup now. Calls are serialised so two writes never overlap. */
  function save(opts: { force?: boolean } = {}): Promise<SaveResult> {
    const run = async (): Promise<SaveResult> => {
      const { folderUri } = useBackupStore.getState();
      if (!folderUri) return { ok: true, skipped: 'no-folder' };
      if (!useTaskStore.getState().hydrated || !useSettingsStore.getState().hydrated) return { ok: true, skipped: 'unchanged' };
      const { tasks, projects, settings } = readState();
      // Never replace a backup with nothing: an empty app (fresh install, or after "erase data")
      // must not wipe the copy the user is relying on.
      if (tasks.length === 0 && projects.length === 0) return { ok: true, skipped: 'empty' };
      const sig = signature();
      if (!opts.force && sig === lastSignature) return { ok: true, skipped: 'unchanged' };

      try {
        const content = serializeBackup(tasks, projects, settings, now());
        await fs.writeBackup(folderUri, content);
        // Read it back: a backup that cannot be read is worse than none, so prove it can.
        const back = await fs.readBackup(folderUri);
        const want = parseBackup(content);
        const got = back === null ? null : parseBackup(back);
        if (!want.ok || !got || !got.ok || got.tasks.length !== want.tasks.length || got.projects.length !== want.projects.length) {
          useBackupStore.getState().setError('The backup file did not save correctly. It will be retried.');
          return { ok: false, message: 'The backup file did not verify.' };
        }
        lastSignature = sig;
        useBackupStore.getState().setSaved(now().toISOString());
        return { ok: true };
      } catch (e) {
        const message = describeError(e);
        useBackupStore.getState().setError(message);
        return { ok: false, message };
      }
    };
    const next = queue.then(run, run);
    queue = next.catch(() => undefined);
    return next;
  }

  function importParsed(content: string): RestoreResult {
    const parsed = parseBackup(content, now());
    if (!parsed.ok) return { ok: false, message: parsed.message };
    const counts = useTaskStore.getState().importRecords({ tasks: parsed.tasks, projects: parsed.projects });
    if (parsed.settings) useSettingsStore.getState().importSettings(parsed.settings);
    return { ok: true, counts, skipped: parsed.skipped };
  }

  /** Choose the backup folder. If it already holds a backup, merge that in FIRST, then save. */
  async function setupFolder(): Promise<SetupResult> {
    let picked: { uri: string; name: string } | null;
    try {
      picked = await fs.pickFolder();
    } catch (e) {
      if (/cancel/i.test(e instanceof Error ? e.message : String(e))) return { ok: false, cancelled: true, message: 'Cancelled.' };
      return { ok: false, message: 'Could not open the folder picker.' };
    }
    if (!picked) return { ok: false, cancelled: true, message: 'Cancelled.' };

    let existing: string | null;
    try {
      existing = await fs.readBackup(picked.uri);
    } catch {
      return { ok: false, message: 'FlowTask could not read that folder. Choose a different one.' };
    }

    let restored: ImportCounts | null = null;
    if (existing !== null) {
      const res = importParsed(existing);
      if (!res.ok) {
        // Do not overwrite a file we cannot read: it may be the only copy of someone's data.
        return { ok: false, message: `That folder already has a file named ${BACKUP_FILE_NAME} that FlowTask cannot read. Choose a different folder.` };
      }
      restored = res.counts;
    }

    useBackupStore.getState().setFolder(picked.uri, picked.name);
    lastSignature = null;
    const saved = await save({ force: true });
    if (!saved.ok) return { ok: false, message: saved.message };
    return { ok: true, restored };
  }

  /** Restore from a file the user picks (for example after reinstalling). Merges, never deletes. */
  async function restoreFromFile(): Promise<RestoreResult> {
    let content: string | null;
    try {
      content = await fs.pickFile();
    } catch (e) {
      if (/cancel/i.test(e instanceof Error ? e.message : String(e))) return { ok: false, cancelled: true, message: 'Cancelled.' };
      return { ok: false, message: 'Could not open that file.' };
    }
    if (content === null) return { ok: false, cancelled: true, message: 'Cancelled.' };
    const res = importParsed(content);
    if (res.ok && useBackupStore.getState().folderUri) void save({ force: true });
    return res;
  }

  function stopAutoBackup() {
    useBackupStore.getState().clearFolder();
    lastSignature = null;
  }

  /** Starts watching for changes. Returns a function that stops it. */
  function start(): () => void {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const schedule = () => {
      if (!useBackupStore.getState().folderUri) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        void save();
      }, AUTOSAVE_DELAY_MS);
    };
    const flush = () => {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      void save();
    };
    const unTasks = useTaskStore.subscribe((s, prev) => {
      if (s.tasks !== prev.tasks || s.projects !== prev.projects) schedule();
    });
    const unSettings = useSettingsStore.subscribe((s, prev) => {
      if (s.settings !== prev.settings) schedule();
    });
    // Leaving the app is the moment data is most at risk, so save right away.
    const appSub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') flush();
    });
    // Catch up on launch, in case the last session ended before the delayed save ran.
    schedule();
    return () => {
      if (timer) clearTimeout(timer);
      unTasks();
      unSettings();
      appSub?.remove();
    };
  }

  return { save, setupFolder, restoreFromFile, stopAutoBackup, start };
}
