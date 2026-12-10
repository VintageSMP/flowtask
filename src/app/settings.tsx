import Constants from 'expo-constants';
import { router } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import { Alert, AppState, Linking, Platform, Pressable, Switch, View } from 'react-native';

import { DateTimeField, SettingRow, Stepper, TextField } from '@/components/forms';
import { AppText, Button, Chip, GlassCard, IconButton, ProBadge, Screen, SectionHeader, tap, toast } from '@/components/ui';
import { canUse } from '@/features/billing/entitlements';
import { describeImport } from '@/features/backup/backup';
import { backupService } from '@/features/backup/instance';
import { exportData } from '@/features/export/share';
import { clearAllNotifications, getPermissionState, requestPermission, syncNotifications, type PermissionState } from '@/features/notifications/scheduler';
import { requestSync, useSyncStore } from '@/features/sync/syncService';
import { useEntitlement, useSettings } from '@/hooks/useData';
import { atMinutes, formatMinutesOfDay, formatShortDate, formatTime, minutesOfDay } from '@/lib/dates';
import { env, isSupabaseConfigured } from '@/lib/env';
import { openLink } from '@/lib/links';
import { useAuthStore } from '@/store/authStore';
import { useBackupStore } from '@/store/backupStore';
import { useSettingsStore } from '@/store/settingsStore';
import { useTaskStore } from '@/store/taskStore';
import { ACCENTS, space, useTheme } from '@/theme';
import type { ThemeMode } from '@/types';

const DAYS = [
  { d: 1, l: 'Mon' },
  { d: 2, l: 'Tue' },
  { d: 3, l: 'Wed' },
  { d: 4, l: 'Thu' },
  { d: 5, l: 'Fri' },
  { d: 6, l: 'Sat' },
  { d: 0, l: 'Sun' },
];

const THEMES: { id: ThemeMode; label: string }[] = [
  { id: 'dark', label: 'Dark' },
  { id: 'light', label: 'Light' },
  { id: 'system', label: 'System' },
];

const LEAD_OPTIONS = [15, 30, 60, 120, 1440];
const leadLabel = (m: number) => (m >= 1440 ? '1 day' : m >= 60 ? `${m / 60} h` : `${m} min`);

export default function SettingsScreen() {
  const { c } = useTheme();
  const settings = useSettings();
  const entitlement = useEntitlement();
  const { update, updateNotifications } = useSettingsStore.getState();
  const { status, user, guest, signOut, deleteAccount } = useAuthStore();
  const sync = useSyncStore();
  const [name, setName] = useState(settings.displayName);
  const [perm, setPerm] = useState<PermissionState>('undetermined');
  const [busy, setBusy] = useState<string | null>(null);
  const backup = useBackupStore();
  const native = Platform.OS !== 'web';

  const refreshPerm = useCallback(() => void getPermissionState().then(setPerm), []);
  useEffect(() => {
    refreshPerm();
    // Coming back from the system settings screen: re-read the permission.
    const sub = AppState.addEventListener('change', (s) => s === 'active' && refreshPerm());
    return () => sub.remove();
  }, [refreshPerm]);

  const n = settings.notifications;
  const notifAllowed = perm === 'granted';

  const enablePermission = async () => {
    const res = await requestPermission();
    setPerm(res);
    if (res === 'granted') {
      void syncNotifications(true);
      toast.show('Notifications enabled');
    } else if (res === 'denied') {
      Alert.alert('Notifications are off', 'Allow notifications for FlowTask in your phone settings to get reminders.', [
        { text: 'Not now', style: 'cancel' },
        { text: 'Open settings', onPress: () => void Linking.openSettings() },
      ]);
    }
  };

  const toggleNotif = (key: 'taskReminders' | 'deadlineReminders' | 'dailyPlan', value: boolean) => {
    updateNotifications({ [key]: value });
    // Turning something on is the natural moment to ask for permission.
    if (value && perm !== 'granted') void enablePermission();
  };

  const doExport = async (kind: 'json' | 'csv') => {
    setBusy(kind);
    const res = await exportData(kind);
    setBusy(null);
    if (!res.ok) toast.error(res.message);
  };

  const doChooseFolder = async () => {
    setBusy('backup');
    const res = await backupService.setupFolder();
    setBusy(null);
    if (res.ok) {
      const restored = res.restored && (res.restored.tasksChanged > 0 || res.restored.projectsChanged > 0) ? `${describeImport(res.restored)} ` : '';
      toast.show(`${restored}Automatic backup is on.`);
    } else if (!res.cancelled) toast.error(res.message);
  };

  const doBackupNow = async () => {
    setBusy('backup');
    const res = await backupService.save({ force: true });
    setBusy(null);
    if (!res.ok) toast.error(res.message);
    else toast.show(res.skipped === 'empty' ? 'Nothing to back up yet. Add a task first.' : 'Backup saved.');
  };

  const doRestore = async () => {
    setBusy('restore');
    const res = await backupService.restoreFromFile();
    setBusy(null);
    if (res.ok) toast.show(res.skipped > 0 ? `${describeImport(res.counts)} ${res.skipped} damaged entries were skipped.` : describeImport(res.counts));
    else if (!res.cancelled) toast.error(res.message);
  };

  const confirmStopBackup = () =>
    Alert.alert('Turn off automatic backup?', 'The backup file stays in your folder. FlowTask just stops updating it.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Turn off', style: 'destructive', onPress: () => backupService.stopAutoBackup() },
    ]);

  const savedAt = backup.lastBackupAt ? new Date(backup.lastBackupAt) : null;
  const backupSubtitle = backup.lastError
    ? backup.lastError
    : savedAt
      ? `Saving to “${backup.folderName ?? 'your folder'}”. Last saved ${formatShortDate(savedAt)}, ${formatTime(savedAt)}.`
      : `Saving to “${backup.folderName ?? 'your folder'}”.`;

  const confirmSignOut = () =>
    Alert.alert('Sign out?', 'Your tasks stay on this device and keep syncing next time you sign in.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign out',
        onPress: async () => {
          // Make sure nothing is left unsynced before the session goes away.
          await requestSync();
          const res = await signOut();
          if (!res.ok) toast.error(res.message ?? 'Could not sign out.');
        },
      },
    ]);

  const confirmDeleteAccount = () =>
    Alert.alert('Delete your account?', 'This permanently deletes your account and all synced data from our servers. Data on this device is also erased. This cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete account',
        style: 'destructive',
        onPress: async () => {
          setBusy('delete');
          const res = await deleteAccount();
          setBusy(null);
          if (!res.ok) return toast.error(res.message ?? 'Could not delete your account.');
          useTaskStore.getState().resetData();
          useSettingsStore.getState().reset();
          await clearAllNotifications();
        },
      },
    ]);

  const confirmEraseLocal = () =>
    Alert.alert('Erase data on this device?', user ? 'Your cloud copy is not affected and will sync back.' : 'You are not signed in, so this deletes all your tasks permanently.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Erase',
        style: 'destructive',
        onPress: async () => {
          useTaskStore.getState().resetData();
          await clearAllNotifications();
          toast.show('Local data erased');
        },
      },
    ]);

  const timeValue = (min: number) => atMinutes(new Date(2000, 0, 1), min);
  const version = Constants.expoConfig?.version ?? '1.0.0';

  return (
    <Screen>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <IconButton icon="chevron-back" label="Back" filled onPress={() => router.back()} />
        <AppText variant="heading">Settings</AppText>
        <View style={{ width: 40 }} />
      </View>

      <SectionHeader title="Account" />
      <GlassCard>
        <TextField
          label="Your name"
          value={name}
          onChangeText={setName}
          onBlur={() => update({ displayName: name.trim().slice(0, 40) })}
          placeholder="Used in your greeting"
          maxLength={40}
          returnKeyType="done"
        />
        {user ? (
          <>
            <SettingRow icon="person-circle-outline" title={user.email ?? 'Signed in'} subtitle={syncSubtitle(sync.status, sync.lastSyncedAt, sync.lastError)} />
            <Button title="Sync now" kind="secondary" small icon="sync" loading={sync.status === 'syncing'} onPress={() => void requestSync()} />
            <View style={{ height: 10 }} />
            <Button title="Sign out" kind="secondary" small onPress={confirmSignOut} />
          </>
        ) : isSupabaseConfigured ? (
          <>
            <SettingRow icon="cloud-offline-outline" title="Not signed in" subtitle={guest ? 'Your tasks are stored on this device only.' : ''} />
            <Button
              title="Sign in or create account"
              small
              onPress={() => useAuthStore.setState({ guest: false })}
            />
          </>
        ) : (
          <SettingRow icon="phone-portrait-outline" title="Local only" subtitle="Cloud sync is not configured in this build. Everything is stored on this device." />
        )}
      </GlassCard>

      <SectionHeader title="Appearance" />
      <GlassCard>
        <View style={{ flexDirection: 'row' }}>
          {THEMES.map((t) => (
            <Chip key={t.id} label={t.label} selected={settings.themeMode === t.id} onPress={() => update({ themeMode: t.id })} />
          ))}
        </View>
        <AppText variant="label" color="tertiary" style={{ marginTop: space.lg, marginBottom: 10, textTransform: 'uppercase' }}>Accent</AppText>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 14 }}>
          {ACCENTS.map((a) => {
            const allowed = !a.premium || canUse('premiumThemes', entitlement);
            const selected = settings.accentId === a.id && allowed;
            return (
              <Pressable
                key={a.id}
                accessibilityRole="button"
                accessibilityState={{ selected, disabled: false }}
                accessibilityLabel={`${a.name} accent${a.premium ? ', Pro' : ''}`}
                onPress={() => {
                  tap('select');
                  if (!allowed) router.push('/paywall');
                  else update({ accentId: a.id });
                }}
                style={{ alignItems: 'center', width: 56 }}
              >
                <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: a.base, borderWidth: selected ? 3 : 0, borderColor: c.text, opacity: allowed ? 1 : 0.55, alignItems: 'center', justifyContent: 'center' }}>
                  {!allowed ? <AppText variant="caption" style={{ color: '#fff', fontSize: 10 }}>PRO</AppText> : null}
                </View>
                <AppText variant="caption" color={selected ? 'text' : 'tertiary'} style={{ marginTop: 4 }}>{a.name}</AppText>
              </Pressable>
            );
          })}
        </View>
      </GlassCard>

      <SectionHeader title="Working hours" />
      <GlassCard>
        <DateTimeField label="Start of day" mode="time" icon="sunny-outline" value={timeValue(settings.workStartMin)} onChange={(d) => d && update({ workStartMin: minutesOfDay(d) })} format={(d) => formatMinutesOfDay(minutesOfDay(d))} clearable={false} />
        <DateTimeField label="End of day" mode="time" icon="moon-outline" value={timeValue(settings.workEndMin)} onChange={(d) => d && update({ workEndMin: minutesOfDay(d) === 0 ? 24 * 60 : minutesOfDay(d) })} format={(d) => formatMinutesOfDay(minutesOfDay(d))} clearable={false} />
        {settings.workEndMin - settings.workStartMin < 60 ? <AppText variant="caption" color="warning" style={{ marginBottom: 8 }}>Your working day is under an hour long.</AppText> : null}
        <AppText variant="label" color="tertiary" style={{ marginVertical: 8, textTransform: 'uppercase' }}>Working days</AppText>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: 6 }}>
          {DAYS.map((d) => (
            <Chip
              key={d.d}
              label={d.l}
              selected={settings.workDays.includes(d.d)}
              onPress={() => update({ workDays: settings.workDays.includes(d.d) ? settings.workDays.filter((x) => x !== d.d) : [...settings.workDays, d.d] })}
            />
          ))}
        </View>
        {settings.workDays.length === 0 ? <AppText variant="caption" color="warning" style={{ marginTop: 6 }}>Select at least one day, or the planner has nothing to work with.</AppText> : null}
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: space.lg }}>
          <View style={{ flex: 1, paddingRight: 12 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <AppText variant="bodyStrong">Buffer between tasks</AppText>
              {!canUse('advancedScheduling', entitlement) ? <ProBadge /> : null}
            </View>
            <AppText variant="caption" color="tertiary">Used by advanced planning</AppText>
          </View>
          <Stepper value={settings.bufferMin} min={0} max={60} step={5} format={(v) => `${v} min`} onChange={(v) => update({ bufferMin: v })} />
        </View>
        <AppText variant="label" color="tertiary" style={{ marginTop: space.lg, marginBottom: 8, textTransform: 'uppercase' }}>Week starts on</AppText>
        <View style={{ flexDirection: 'row' }}>
          <Chip label="Monday" selected={settings.weekStart === 1} onPress={() => update({ weekStart: 1 })} />
          <Chip label="Sunday" selected={settings.weekStart === 0} onPress={() => update({ weekStart: 0 })} />
        </View>
      </GlassCard>

      <SectionHeader title="Notifications" />
      <GlassCard>
        {perm === 'unsupported' ? (
          <AppText color="tertiary">Notifications are not supported on this platform.</AppText>
        ) : (
          <>
            {!notifAllowed ? (
              <View style={{ marginBottom: space.md }}>
                <AppText color="secondary">{perm === 'denied' ? 'Notifications are blocked for FlowTask in your phone settings.' : 'Allow notifications to get reminders and your daily plan.'}</AppText>
                <Button title={perm === 'denied' ? 'Open phone settings' : 'Allow notifications'} small style={{ marginTop: space.md }} onPress={perm === 'denied' ? () => void Linking.openSettings() : enablePermission} />
              </View>
            ) : null}
            <SettingRow icon="alarm-outline" title="Task reminders" subtitle="Before a task starts" right={<Switch value={n.taskReminders} onValueChange={(v) => toggleNotif('taskReminders', v)} trackColor={{ true: c.accent }} />} />
            <SettingRow icon="flag-outline" title="Deadline reminders" subtitle={`${leadLabel(n.deadlineLeadMin)} before a deadline`} right={<Switch value={n.deadlineReminders} onValueChange={(v) => toggleNotif('deadlineReminders', v)} trackColor={{ true: c.accent }} />} />
            {n.deadlineReminders ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: 6, marginBottom: 8 }}>
                {LEAD_OPTIONS.map((m) => (
                  <Chip key={m} label={leadLabel(m)} selected={n.deadlineLeadMin === m} onPress={() => updateNotifications({ deadlineLeadMin: m })} />
                ))}
              </View>
            ) : null}
            <SettingRow icon="sparkles-outline" title="Daily planning" subtitle="A summary of your day" right={<Switch value={n.dailyPlan} onValueChange={(v) => toggleNotif('dailyPlan', v)} trackColor={{ true: c.accent }} />} />
            {n.dailyPlan ? (
              <DateTimeField label="Send at" mode="time" icon="time-outline" value={timeValue(n.dailyPlanTimeMin)} onChange={(d) => d && updateNotifications({ dailyPlanTimeMin: minutesOfDay(d) })} format={(d) => formatMinutesOfDay(minutesOfDay(d))} clearable={false} />
            ) : null}
          </>
        )}
      </GlassCard>

      {native ? (
        <>
          <SectionHeader title="Backup" />
          <GlassCard>
            {backup.folderUri ? (
              <>
                <SettingRow icon={backup.lastError ? 'alert-circle-outline' : 'cloud-done-outline'} title="Automatic backup is on" subtitle={backupSubtitle} />
                <SettingRow icon="save-outline" title="Back up now" onPress={busy ? undefined : () => void doBackupNow()} />
                <SettingRow icon="folder-open-outline" title="Change backup folder" onPress={busy ? undefined : () => void doChooseFolder()} />
                <SettingRow icon="close-circle-outline" title="Turn off automatic backup" onPress={confirmStopBackup} />
              </>
            ) : (
              <SettingRow
                icon="cloud-upload-outline"
                title="Automatic backup"
                subtitle="Choose a folder (for example Documents). FlowTask keeps a copy there that survives uninstalling the app."
                onPress={busy ? undefined : () => void doChooseFolder()}
              />
            )}
            <SettingRow icon="download-outline" title="Restore from backup file" subtitle="After reinstalling or on a new phone" onPress={busy ? undefined : () => void doRestore()} />
          </GlassCard>
        </>
      ) : null}

      <SectionHeader title="Your data" />
      <GlassCard>
        <SettingRow icon="document-text-outline" title="Export as CSV" subtitle="Open in Excel or Google Sheets" onPress={busy ? undefined : () => void doExport('csv')} />
        <SettingRow icon="code-slash-outline" title="Export as JSON" subtitle="Complete backup of tasks, projects and settings" onPress={busy ? undefined : () => void doExport('json')} />
        <SettingRow icon="trash-outline" title="Erase data on this device" onPress={confirmEraseLocal} danger />
      </GlassCard>

      {!entitlement.isPro ? (
        <GlassCard onPress={() => router.push('/paywall')} style={{ marginTop: space.xl }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <ProBadge />
            <AppText variant="bodyStrong" style={{ flex: 1 }}>FlowTask Pro</AppText>
          </View>
          <AppText variant="caption" color="secondary" style={{ marginTop: 6 }}>Advanced planning, 90-day analytics, unlimited projects and premium themes.</AppText>
        </GlassCard>
      ) : null}

      <SectionHeader title="About" />
      <GlassCard>
        <SettingRow icon="information-circle-outline" title="FlowTask" subtitle={`Version ${version}`} />
        {env.privacyUrl ? <SettingRow icon="shield-checkmark-outline" title="Privacy policy" onPress={() => void openLink(env.privacyUrl)} /> : null}
        {env.termsUrl ? <SettingRow icon="reader-outline" title="Terms of service" onPress={() => void openLink(env.termsUrl)} /> : null}
      </GlassCard>

      {status === 'signedIn' ? (
        <>
          <SectionHeader title="Danger zone" />
          <GlassCard>
            <SettingRow icon="warning-outline" title="Delete account" subtitle="Permanently removes your account and cloud data" onPress={busy === 'delete' ? undefined : confirmDeleteAccount} danger />
          </GlassCard>
        </>
      ) : null}
    </Screen>
  );
}

function syncSubtitle(status: string, last: string | null, err: string | null): string {
  if (status === 'syncing') return 'Syncing…';
  if (status === 'offline') return 'Offline. Changes will sync when you are back online.';
  if (status === 'error') return err ?? 'Sync failed. Will retry.';
  if (last) return `Synced ${new Date(last).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
  return 'Signed in';
}
