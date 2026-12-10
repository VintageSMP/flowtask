import { Directory, File, FileMode } from 'expo-file-system';

import { BACKUP_FILE_NAME } from './backup';
import type { BackupFs } from './service';

/**
 * Real file access on the device (Android Storage Access Framework / iOS document picker).
 * Kept apart from the logic in service.ts so that logic can be tested without native modules.
 */

function findBackup(dir: Directory): File | null {
  for (const entry of dir.list()) {
    if (entry instanceof File && entry.name === BACKUP_FILE_NAME) return entry;
  }
  return null;
}

export const nativeBackupFs: BackupFs = {
  async pickFolder() {
    const dir = await Directory.pickDirectoryAsync();
    return { uri: dir.uri, name: dir.name || 'the chosen folder' };
  },

  async readBackup(folderUri) {
    const file = findBackup(new Directory(folderUri));
    return file ? await file.text() : null;
  },

  async writeBackup(folderUri, content) {
    const dir = new Directory(folderUri);
    const file = findBackup(dir) ?? dir.createFile(BACKUP_FILE_NAME, 'application/json');
    // Truncate explicitly: on Android 10+ a plain "w" open is not guaranteed to cut off the old
    // contents, and a shorter backup would otherwise be followed by leftover bytes of the old one.
    const handle = file.open(FileMode.Truncate);
    try {
      handle.writeBytesSync(new TextEncoder().encode(content));
    } finally {
      handle.close();
    }
  },

  async pickFile() {
    const res = await File.pickFileAsync({ mimeTypes: ['application/json', 'application/octet-stream', 'text/plain'] });
    if (res.canceled) return null;
    return await res.result.text();
  },
};
