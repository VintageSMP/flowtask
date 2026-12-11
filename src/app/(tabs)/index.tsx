import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React, { useCallback, useMemo, useState } from 'react';
import { Pressable, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { FadeInDown } from 'react-native-reanimated';

import { RestoreBackupCard } from '@/components/RestoreBackupCard';
import { TaskRow } from '@/components/TaskRow';
import { AppText, Button, EmptyState, GlassCard, IconButton, ProgressRing, Screen, SectionHeader, tap, toast } from '@/components/ui';
import { currentStreak, rangeStats, todaySummary, upcomingDeadlines } from '@/features/stats/stats';
import { useSyncStore } from '@/features/sync/syncService';
import { useNow, useProjectMap, useSettings, useTasks } from '@/hooks/useData';
import { formatDuration, formatLongDate, formatShortDate, formatTime, parseISO, relativeDay } from '@/lib/dates';
import { dayMessage, greetingFor } from '@/lib/greeting';
import { isSupabaseConfigured } from '@/lib/env';
import { useTaskStore } from '@/store/taskStore';
import { useTimerInset } from '@/hooks/useTimer';
import { TAB_INSET, space, useTheme } from '@/theme';

import { AddFab } from './tasks';

export default function Dashboard() {
  const timerInset = useTimerInset();
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const tasks = useTasks();
  const projectMap = useProjectMap();
  const settings = useSettings();
  const now = useNow();
  const [quick, setQuick] = useState('');

  const today = useMemo(() => todaySummary(tasks, now), [tasks, now]);
  const upcoming = useMemo(() => upcomingDeadlines(tasks, now, 7).slice(0, 5), [tasks, now]);
  const week = useMemo(() => rangeStats(tasks, 7, now), [tasks, now]);
  const streak = useMemo(() => currentStreak(tasks, now), [tasks, now]);

  const todayList = useMemo(() => {
    const t = (x: (typeof tasks)[number]) => parseISO(x.scheduledStart)?.getTime() ?? parseISO(x.dueAt)?.getTime() ?? Infinity;
    return [...today.open].sort((a, b) => t(a) - t(b));
  }, [today.open]);

  const onToggle = useCallback((id: string) => useTaskStore.getState().toggleTask(id), []);
  const onOpen = useCallback((id: string) => router.push({ pathname: '/task/[id]', params: { id } }), []);
  const onDelete = useCallback((id: string) => {
    const removed = useTaskStore.getState().deleteTask(id);
    if (removed) toast.show('Task deleted', { actionLabel: 'Undo', onAction: () => useTaskStore.getState().restoreTask(removed.id) });
  }, []);

  const addQuick = () => {
    const title = quick.trim();
    if (!title) return;
    // Quick-add lands on today so it shows up here straight away.
    const due = new Date();
    due.setHours(23, 59, 0, 0);
    useTaskStore.getState().addTask({ title, dueAt: due.toISOString() });
    tap('success');
    setQuick('');
  };

  return (
    <View style={{ flex: 1 }}>
      <Screen bottomInset={TAB_INSET + timerInset} keyboardShouldPersistTaps="handled">
        <Animated.View entering={FadeInDown.duration(400)} style={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between' }}>
          <View style={{ flex: 1, paddingRight: space.md }}>
            <AppText variant="caption" color="tertiary" style={{ textTransform: 'uppercase', letterSpacing: 1 }}>{formatLongDate(now)}</AppText>
            <AppText variant="display" style={{ marginTop: 4 }}>{greetingFor(now, settings.displayName)}</AppText>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            {isSupabaseConfigured ? <SyncDot /> : null}
            <IconButton icon="settings-outline" label="Settings" filled onPress={() => router.push('/settings')} />
          </View>
        </Animated.View>

        <Animated.View entering={FadeInDown.delay(80).duration(400)}>
          <GlassCard strong style={{ marginTop: space.xl }} padding={space.xl}>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <ProgressRing percent={today.percent} sublabel="done today" />
              <View style={{ flex: 1, marginLeft: space.xl }}>
                <AppText variant="heading">{today.done.length} of {today.total} tasks</AppText>
                <AppText color="secondary" style={{ marginTop: 6 }}>{dayMessage(today.done.length, today.total, today.overdue.length)}</AppText>
              </View>
            </View>
          </GlassCard>
        </Animated.View>

        <Animated.View entering={FadeInDown.delay(140).duration(400)} style={{ flexDirection: 'row', gap: 10, marginTop: space.md }}>
          <Stat icon="flame" label="Streak" value={`${streak}d`} tint={c.warning} />
          <Stat icon="time" label="To do" value={formatDuration(today.plannedMinutes)} tint={c.accent} />
          <Stat icon="trending-up" label="7-day rate" value={`${week.rate}%`} tint={c.success} />
        </Animated.View>

        <View style={{ flexDirection: 'row', alignItems: 'center', height: 50, borderRadius: 14, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface, paddingHorizontal: 12, marginTop: space.lg }}>
          <Ionicons name="add-circle-outline" size={20} color={c.accent} />
          <TextInput
            value={quick}
            onChangeText={setQuick}
            onSubmitEditing={addQuick}
            placeholder="Quick add for today"
            placeholderTextColor={c.textTertiary}
            accessibilityLabel="Quick add a task for today"
            returnKeyType="done"
            maxLength={300}
            style={{ flex: 1, marginLeft: 10, color: c.text, fontFamily: 'Inter_400Regular', fontSize: 15 }}
          />
          {quick.trim() ? (
            <Pressable accessibilityRole="button" accessibilityLabel="Add task" hitSlop={10} onPress={addQuick}>
              <AppText variant="bodyStrong" color="accent">Add</AppText>
            </Pressable>
          ) : null}
        </View>

        <SectionHeader title="Today" action={todayList.length ? 'Open planner' : undefined} onAction={() => router.push('/planner')} />
        {todayList.length === 0 && today.done.length === 0 ? (
          <GlassCard>
            <EmptyState icon="sunny-outline" title="Your day is open" message="Add a task above, or let the Smart Planner organise what you have." action={<Button title="Plan my day" icon="sparkles" onPress={() => router.push('/planner')} />} />
          </GlassCard>
        ) : (
          <>
            {todayList.map((t) => (
              <TaskRow key={t.id} task={t} project={t.projectId ? projectMap.get(t.projectId) : undefined} now={now} onToggle={onToggle} onOpen={onOpen} onDelete={onDelete} />
            ))}
            {today.done.length > 0 ? (
              <AppText variant="caption" color="tertiary" style={{ marginTop: 4 }}>
                {today.done.length} completed today
              </AppText>
            ) : null}
          </>
        )}

        {tasks.length === 0 ? <RestoreBackupCard style={{ marginTop: space.md }} /> : null}

        <SectionHeader title="Upcoming deadlines" action={upcoming.length ? 'All tasks' : undefined} onAction={() => router.push('/tasks')} />
        {upcoming.length === 0 ? (
          <AppText color="tertiary">No deadlines in the next 7 days.</AppText>
        ) : (
          <GlassCard padding={0}>
            {upcoming.map((t, i) => {
              const due = parseISO(t.dueAt) as Date;
              const hours = (due.getTime() - now.getTime()) / 3_600_000;
              return (
                <Pressable
                  key={t.id}
                  accessibilityRole="button"
                  accessibilityLabel={`${t.title}, due ${relativeDay(due, now)}`}
                  onPress={() => onOpen(t.id)}
                  style={{ flexDirection: 'row', alignItems: 'center', padding: space.lg, borderTopWidth: i === 0 ? 0 : 1, borderTopColor: c.border }}
                >
                  <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: hours < 24 ? c.danger : hours < 72 ? c.warning : c.success, marginRight: 12 }} />
                  <AppText variant="bodyStrong" style={{ flex: 1 }} numberOfLines={1}>{t.title}</AppText>
                  <AppText variant="caption" color="secondary">{relativeDay(due, now)}{due.getHours() || due.getMinutes() ? `, ${formatTime(due)}` : `, ${formatShortDate(due)}`}</AppText>
                </Pressable>
              );
            })}
          </GlassCard>
        )}
      </Screen>
      <AddFab bottom={insets.bottom + 92} />
    </View>
  );
}

function Stat({ icon, label, value, tint }: { icon: React.ComponentProps<typeof Ionicons>['name']; label: string; value: string; tint: string }) {
  return (
    <GlassCard style={{ flex: 1 }} padding={space.md}>
      <Ionicons name={icon} size={18} color={tint} />
      <AppText variant="heading" style={{ marginTop: 8 }}>{value}</AppText>
      <AppText variant="caption" color="tertiary">{label}</AppText>
    </GlassCard>
  );
}

function SyncDot() {
  const { c } = useTheme();
  const status = useSyncStore((s) => s.status);
  const cfg = {
    idle: { icon: 'cloud-done-outline' as const, color: c.success, label: 'Synced' },
    syncing: { icon: 'sync-outline' as const, color: c.accent, label: 'Syncing' },
    offline: { icon: 'cloud-offline-outline' as const, color: c.textTertiary, label: 'Offline: changes will sync later' },
    error: { icon: 'alert-circle-outline' as const, color: c.warning, label: 'Sync problem' },
    disabled: { icon: 'cloud-outline' as const, color: c.textTertiary, label: 'Local only' },
  }[status];
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={cfg.label} hitSlop={8} onPress={() => toast.show(cfg.label)} style={{ padding: 6 }}>
      <Ionicons name={cfg.icon} size={20} color={cfg.color} />
    </Pressable>
  );
}
