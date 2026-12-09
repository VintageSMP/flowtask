import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';

import { useSettingsStore } from '@/store/settingsStore';
import { selectLiveProjects, selectLiveTasks, useTaskStore } from '@/store/taskStore';

import { buildExportBundle, exportFileName, toCSV, toJSON } from './exporter';

export type ExportResult = { ok: true } | { ok: false; message: string };

/** Writes the user's data to a file in the cache directory and opens the system share sheet. */
export async function exportData(kind: 'json' | 'csv'): Promise<ExportResult> {
  try {
    const now = new Date();
    const state = useTaskStore.getState();
    const tasks = selectLiveTasks(state);
    const projects = selectLiveProjects(state);
    const content =
      kind === 'json'
        ? toJSON(buildExportBundle(tasks, projects, useSettingsStore.getState().settings, now))
        : toCSV(tasks, projects);
    const name = exportFileName(kind, now);

    if (Platform.OS === 'web') {
      const blob = new Blob([content], { type: kind === 'json' ? 'application/json' : 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      a.click();
      URL.revokeObjectURL(url);
      return { ok: true };
    }

    const file = new File(Paths.cache, name);
    file.create({ overwrite: true });
    await file.write(content);

    if (!(await Sharing.isAvailableAsync())) {
      return { ok: false, message: 'Sharing is not available on this device.' };
    }
    await Sharing.shareAsync(file.uri, {
      mimeType: kind === 'json' ? 'application/json' : 'text/csv',
      dialogTitle: 'Export FlowTask data',
      UTI: kind === 'json' ? 'public.json' : 'public.comma-separated-values-text',
    });
    return { ok: true };
  } catch (e) {
    console.warn('[export] failed', e);
    return { ok: false, message: 'Could not create the export file. Please try again.' };
  }
}
