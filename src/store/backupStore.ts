import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import { dataStorage } from '@/lib/storage';

interface BackupState {
  /** Folder the user chose for the automatic backup file (a persisted Android folder permission). */
  folderUri: string | null;
  folderName: string | null;
  lastBackupAt: string | null;
  lastError: string | null;
  setFolder: (uri: string, name: string) => void;
  clearFolder: () => void;
  setSaved: (at: string) => void;
  setError: (message: string | null) => void;
}

export const useBackupStore = create<BackupState>()(
  persist(
    (set) => ({
      folderUri: null,
      folderName: null,
      lastBackupAt: null,
      lastError: null,
      setFolder: (folderUri, folderName) => set({ folderUri, folderName, lastError: null }),
      clearFolder: () => set({ folderUri: null, folderName: null, lastBackupAt: null, lastError: null }),
      setSaved: (lastBackupAt) => set({ lastBackupAt, lastError: null }),
      setError: (lastError) => set({ lastError }),
    }),
    {
      name: 'flowtask.backup.v1',
      version: 1,
      storage: createJSONStorage(() => dataStorage),
      partialize: (s) => ({ folderUri: s.folderUri, folderName: s.folderName, lastBackupAt: s.lastBackupAt, lastError: s.lastError }),
    },
  ),
);
