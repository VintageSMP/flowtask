import { nativeBackupFs } from './nativeFs';
import { createBackupService } from './service';

/** The app-wide backup service, backed by the device's real file access. Not used on web. */
export const backupService = createBackupService(nativeBackupFs);
