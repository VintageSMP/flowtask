import { Ionicons } from '@expo/vector-icons';
import React, { useState } from 'react';
import { Platform, View } from 'react-native';

import { describeImport } from '@/features/backup/backup';
import { backupService } from '@/features/backup/instance';
import { space, useTheme } from '@/theme';

import { AppText, GlassCard, toast } from './ui';

/** Shown while the app is empty, so someone who just reinstalled can bring their data back in one tap. */
export function RestoreBackupCard({ style }: { style?: React.ComponentProps<typeof GlassCard>['style'] }) {
  const { c } = useTheme();
  const [busy, setBusy] = useState(false);
  if (Platform.OS === 'web') return null;

  const restore = async () => {
    if (busy) return;
    setBusy(true);
    const res = await backupService.restoreFromFile();
    setBusy(false);
    if (res.ok) toast.show(describeImport(res.counts));
    else if (!res.cancelled) toast.error(res.message);
  };

  return (
    <GlassCard onPress={() => void restore()} style={style} accessibilityRole="button" accessibilityLabel="Restore from a backup file">
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
        <Ionicons name="download-outline" size={24} color={c.accent} />
        <View style={{ flex: 1 }}>
          <AppText variant="bodyStrong">{busy ? 'Restoring…' : 'Reinstalled? Restore your data'}</AppText>
          <AppText variant="caption" color="secondary" style={{ marginTop: 2 }}>
            Pick your FlowTask-backup.json file to bring back your tasks, projects and settings.
          </AppText>
        </View>
      </View>
    </GlassCard>
  );
}
