import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React, { useCallback, useMemo, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';

import { AppText, Button, EmptyState, GlassCard, ProBadge, Screen, SectionHeader, tap, toast } from '@/components/ui';
import { canUse } from '@/features/billing/entitlements';
import {
  findConflicts,
  findMissedTasks,
  isOpen,
  planTasks,
  suggestReschedule,
  type PlanMode,
  type PlanResult,
} from '@/features/scheduler/scheduler';
import { useEntitlement, useNow, usePlannerSettings, useProjectMap, useTasks } from '@/hooks/useData';
import { addDays, formatDuration, formatMinutesOfDay, formatTime, formatWeekday, isSameDay, parseISO, startOfDay } from '@/lib/dates';
import { snapshotSchedules, useTaskStore } from '@/store/taskStore';
import { useTimerInset } from '@/hooks/useTimer';
import { TAB_INSET, hexToRgba, radius, space, useTheme } from '@/theme';
import type { Task } from '@/types';

export default function PlannerScreen() {
  const timerInset = useTimerInset();
  const { c } = useTheme();
  const tasks = useTasks();
  const projectMap = useProjectMap();
  const settings = usePlannerSettings();
  const entitlement = useEntitlement();
  const now = useNow();
  const [day, setDay] = useState(() => startOfDay(new Date()));
  const [advanced, setAdvanced] = useState(false);
  const [lastReport, setLastReport] = useState<PlanResult | null>(null);

  const mode: PlanMode = advanced && canUse('advancedScheduling', entitlement) ? 'advanced' : 'basic';
  const byId = useMemo(() => new Map(tasks.map((t) => [t.id, t])), [tasks]);
  const missed = useMemo(() => findMissedTasks(tasks, now).filter((t) => !t.pinned), [tasks, now]);
  const unscheduled = useMemo(() => tasks.filter((t) => isOpen(t) && !t.scheduledStart), [tasks]);
  const conflicts = useMemo(() => findConflicts(tasks), [tasks]);
  const conflictIds = useMemo(() => new Set(conflicts.flatMap(([a, b]) => [a.id, b.id])), [conflicts]);

  const days = useMemo(() => Array.from({ length: 14 }, (_, i) => addDays(startOfDay(now), i)), [now]);
  const dayTasks = useMemo(
    () =>
      tasks
        .filter((t) => isOpen(t) && t.scheduledStart && isSameDay(parseISO(t.scheduledStart) as Date, day))
        .sort((a, b) => (a.scheduledStart as string).localeCompare(b.scheduledStart as string)),
    [tasks, day],
  );
  const dayMinutes = dayTasks.reduce((s, t) => s + t.estimateMin, 0);
  const capacity = settings.workDays.includes(day.getDay()) ? settings.workEndMin - settings.workStartMin : 0;

  /** Applies a plan and offers Undo that restores every touched task exactly. */
  const apply = useCallback(
    (plan: PlanResult, label: string) => {
      const store = useTaskStore.getState();
      const ids = plan.placements.map((p) => p.taskId);
      const before = snapshotSchedules(Object.values(store.tasks), ids);
      store.applyPlacements(plan.placements);
      setLastReport(plan);
      tap('success');
      const placed = plan.placements.length;
      if (placed > 0) {
        toast.show(`${label}: ${placed} ${placed === 1 ? 'task' : 'tasks'} scheduled`, {
          actionLabel: 'Undo',
          onAction: () => useTaskStore.getState().restoreSchedules(before),
        });
      }
    },
    [],
  );

  const planDay = () => {
    const plan = planTasks(tasks, settings, { now, mode, keepFuture: false });
    if (plan.placements.length === 0 && plan.unplaced.length === 0) {
      toast.show('Nothing to plan. Add a task first.');
      return;
    }
    apply(plan, 'Planned');
    const first = plan.placements[0];
    if (first) setDay(startOfDay(first.start));
  };

  const planOnlyNew = () => {
    const plan = planTasks(tasks, settings, { now, mode, keepFuture: true });
    if (plan.placements.length === 0) {
      toast.show(plan.unplaced.length ? 'No room left in your working hours.' : 'Everything open is already planned.');
      setLastReport(plan);
      return;
    }
    apply(plan, 'Added');
  };

  const reschedule = () => {
    const plan = suggestReschedule(tasks, settings, now, mode);
    if (plan.placements.length === 0) {
      toast.show('No free time found for the missed tasks.');
      setLastReport(plan);
      return;
    }
    apply(plan, 'Rescheduled');
  };

  const toggleAdvanced = () => {
    if (!canUse('advancedScheduling', entitlement)) {
      router.push('/paywall');
      return;
    }
    setAdvanced((a) => !a);
  };

  const titleOf = (id: string) => byId.get(id)?.title ?? 'Task';

  return (
    <Screen bottomInset={TAB_INSET + timerInset}>
      <AppText variant="display">Planner</AppText>
      <AppText color="secondary" style={{ marginTop: 4 }}>
        Working hours {formatMinutesOfDay(settings.workStartMin)}–{formatMinutesOfDay(settings.workEndMin)}
        {settings.workDays.length === 0 ? ' · no working days set' : ''}
      </AppText>

      {settings.workDays.length === 0 ? (
        <GlassCard style={{ marginTop: space.lg }}>
          <AppText color="warning">No working days are selected, so nothing can be planned.</AppText>
          <Button title="Open settings" kind="secondary" small style={{ marginTop: space.md }} onPress={() => router.push('/settings')} />
        </GlassCard>
      ) : (
        <GlassCard strong style={{ marginTop: space.lg }} padding={space.lg}>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <View style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: c.accentSoft, alignItems: 'center', justifyContent: 'center', marginRight: 12 }}>
              <Ionicons name="sparkles" size={22} color={c.accent} />
            </View>
            <View style={{ flex: 1 }}>
              <AppText variant="heading">Smart plan</AppText>
              <AppText variant="caption" color="secondary">
                {unscheduled.length} unplanned · {missed.length} missed
              </AppText>
            </View>
          </View>
          <AppText color="secondary" style={{ marginTop: space.md }}>
            Fits your open tasks into free time by priority, deadline and duration. Tasks you timed yourself are never moved.
          </AppText>
          <Pressable onPress={toggleAdvanced} accessibilityRole="switch" accessibilityState={{ checked: mode === 'advanced' }} accessibilityLabel="Advanced planning" style={{ flexDirection: 'row', alignItems: 'center', marginTop: space.md }}>
            <Ionicons name={mode === 'advanced' ? 'checkbox' : 'square-outline'} size={22} color={mode === 'advanced' ? c.accent : c.textTertiary} />
            <AppText style={{ marginLeft: 10, flex: 1 }}>Advanced: 14 days, buffers, deadline protection</AppText>
            {!canUse('advancedScheduling', entitlement) ? <ProBadge /> : null}
          </Pressable>
          <View style={{ flexDirection: 'row', gap: 10, marginTop: space.lg }}>
            <Button title="Plan everything" icon="flash" onPress={planDay} style={{ flex: 1 }} />
          </View>
          <View style={{ flexDirection: 'row', gap: 10, marginTop: 10 }}>
            <Button title="Add new only" kind="secondary" small onPress={planOnlyNew} style={{ flex: 1 }} />
            <Button title="Clear plan" kind="ghost" small onPress={() => {
              const store = useTaskStore.getState();
              const ids = tasks.filter((t) => isOpen(t) && !t.pinned && t.scheduledStart).map((t) => t.id);
              if (ids.length === 0) return toast.show('No planned tasks to clear.');
              const before = snapshotSchedules(Object.values(store.tasks), ids);
              store.clearSchedule(ids);
              toast.show(`Cleared ${ids.length} planned ${ids.length === 1 ? 'task' : 'tasks'}`, { actionLabel: 'Undo', onAction: () => useTaskStore.getState().restoreSchedules(before) });
            }} style={{ flex: 1 }} />
          </View>
        </GlassCard>
      )}

      {lastReport && (lastReport.unplaced.length > 0 || lastReport.atRisk.length > 0) ? (
        <GlassCard style={{ marginTop: space.md, borderColor: hexToRgba(c.warning, 0.5) }}>
          {lastReport.atRisk.length > 0 ? (
            <View style={{ marginBottom: lastReport.unplaced.length ? space.md : 0 }}>
              <AppText variant="bodyStrong" color="warning">Deadline risk</AppText>
              {lastReport.atRisk.slice(0, 5).map((id) => {
                const late = lastReport.placements.find((p) => p.taskId === id)?.late;
                return <AppText key={id} variant="caption" color="secondary" style={{ marginTop: 3 }}>• {titleOf(id)} {late ? 'cannot finish before its deadline' : 'finishes close to its deadline'}</AppText>;
              })}
            </View>
          ) : null}
          {lastReport.unplaced.length > 0 ? (
            <View>
              <AppText variant="bodyStrong" color="warning">Could not fit</AppText>
              {lastReport.unplaced.slice(0, 5).map((u) => (
                <AppText key={u.taskId} variant="caption" color="secondary" style={{ marginTop: 3 }}>
                  • {titleOf(u.taskId)}: {u.reason === 'too-long' ? 'longer than a working day, shorten the estimate' : 'no free time in the planning window'}
                </AppText>
              ))}
            </View>
          ) : null}
        </GlassCard>
      ) : null}

      {missed.length > 0 ? (
        <>
          <SectionHeader title="Missed" />
          <GlassCard style={{ borderColor: hexToRgba(c.danger, 0.4) }}>
            <AppText>{missed.length} {missed.length === 1 ? 'task was' : 'tasks were'} planned for a time that has passed.</AppText>
            {missed.slice(0, 3).map((t) => (
              <AppText key={t.id} variant="caption" color="secondary" style={{ marginTop: 4 }}>• {t.title}</AppText>
            ))}
            <Button title="Suggest new times" icon="refresh" onPress={reschedule} style={{ marginTop: space.md }} />
          </GlassCard>
        </>
      ) : null}

      {conflicts.length > 0 ? (
        <>
          <SectionHeader title="Conflicts" />
          <GlassCard style={{ borderColor: hexToRgba(c.warning, 0.5) }}>
            {conflicts.slice(0, 3).map(([a, b]) => (
              <AppText key={a.id + b.id} variant="caption" color="secondary" style={{ marginBottom: 3 }}>⚠ “{a.title}” overlaps “{b.title}”</AppText>
            ))}
            <AppText variant="caption" color="tertiary" style={{ marginTop: 4 }}>Move one of them, or run Plan everything (timed tasks stay put).</AppText>
          </GlassCard>
        </>
      ) : null}

      <SectionHeader title="Schedule" />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, marginBottom: space.md }}>
        {days.map((d) => {
          const selected = isSameDay(d, day);
          const count = tasks.filter((t) => isOpen(t) && t.scheduledStart && isSameDay(parseISO(t.scheduledStart) as Date, d)).length;
          return (
            <Pressable
              key={d.getTime()}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              accessibilityLabel={`${formatWeekday(d, 'long')} ${d.getDate()}, ${count} planned`}
              onPress={() => {
                tap('select');
                setDay(d);
              }}
              style={{ width: 54, paddingVertical: 10, marginRight: 8, borderRadius: radius.md, alignItems: 'center', backgroundColor: selected ? c.accent : c.surface, borderWidth: 1, borderColor: selected ? c.accent : c.border }}
            >
              <AppText variant="caption" style={{ color: selected ? '#fff' : c.textTertiary }}>{formatWeekday(d)}</AppText>
              <AppText variant="heading" style={{ color: selected ? '#fff' : c.text }}>{d.getDate()}</AppText>
              <View style={{ width: 5, height: 5, borderRadius: 3, marginTop: 3, backgroundColor: count > 0 ? (selected ? '#fff' : c.accent) : 'transparent' }} />
            </Pressable>
          );
        })}
      </ScrollView>

      {capacity > 0 ? (
        <View style={{ marginBottom: space.md }}>
          <View style={{ height: 6, borderRadius: 3, backgroundColor: c.border, overflow: 'hidden' }}>
            <View style={{ width: `${Math.min(100, (dayMinutes / capacity) * 100)}%`, height: 6, backgroundColor: dayMinutes > capacity ? c.danger : c.accent }} />
          </View>
          <AppText variant="caption" color="tertiary" style={{ marginTop: 4 }}>
            {formatDuration(dayMinutes)} planned of {formatDuration(capacity)} available{dayMinutes > capacity ? ' (over capacity)' : ''}
          </AppText>
        </View>
      ) : (
        <AppText variant="caption" color="tertiary" style={{ marginBottom: space.md }}>Not a working day.</AppText>
      )}

      {dayTasks.length === 0 ? (
        <EmptyState icon="calendar-clear-outline" title="Nothing scheduled" message={unscheduled.length ? 'Tap “Plan everything” to fill this day with your open tasks.' : 'Add tasks, then plan your day.'} />
      ) : (
        dayTasks.map((t) => <TimelineItem key={t.id} task={t} now={now} conflict={conflictIds.has(t.id)} color={t.projectId ? projectMap.get(t.projectId)?.color : undefined} />)
      )}

      {unscheduled.length > 0 ? (
        <>
          <SectionHeader title={`Not planned yet (${unscheduled.length})`} />
          {unscheduled.slice(0, 8).map((t) => (
            <Pressable key={t.id} accessibilityRole="button" onPress={() => router.push({ pathname: '/task/[id]', params: { id: t.id } })} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 8 }}>
              <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: c.priority[t.priority], marginRight: 12 }} />
              <AppText style={{ flex: 1 }} numberOfLines={1}>{t.title}</AppText>
              <AppText variant="caption" color="tertiary">{formatDuration(t.estimateMin)}</AppText>
            </Pressable>
          ))}
        </>
      ) : null}
    </Screen>
  );
}

function TimelineItem({ task, now, conflict, color }: { task: Task; now: Date; conflict: boolean; color?: string }) {
  const { c } = useTheme();
  const start = parseISO(task.scheduledStart) as Date;
  const end = parseISO(task.scheduledEnd) as Date;
  const isNow = start.getTime() <= now.getTime() && now.getTime() < end.getTime();
  const past = end.getTime() <= now.getTime();
  const tint = color ?? c.priority[task.priority];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${task.title}, ${formatTime(start)} to ${formatTime(end)}${task.pinned ? ', pinned' : ''}${conflict ? ', conflict' : ''}`}
      onPress={() => router.push({ pathname: '/task/[id]', params: { id: task.id } })}
      style={{ flexDirection: 'row', marginBottom: 10 }}
    >
      <View style={{ width: 56, alignItems: 'flex-end', paddingRight: 12, paddingTop: 12 }}>
        <AppText variant="caption" color={isNow ? 'accent' : 'secondary'}>{formatTime(start)}</AppText>
        <AppText variant="caption" color="tertiary" style={{ fontSize: 10 }}>{formatTime(end)}</AppText>
      </View>
      <GlassCard
        style={{ flex: 1, borderColor: conflict ? c.warning : isNow ? c.accent : c.border, opacity: past && !task.completedAt ? 0.7 : 1 }}
        padding={space.md}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <View style={{ width: 4, alignSelf: 'stretch', borderRadius: 2, backgroundColor: tint, marginRight: 10 }} />
          <View style={{ flex: 1 }}>
            <AppText variant="bodyStrong" numberOfLines={2}>{task.title}</AppText>
            <AppText variant="caption" color="tertiary" style={{ marginTop: 2 }}>
              {formatDuration(task.estimateMin)}{isNow ? ' · now' : ''}{past ? ' · time passed' : ''}
            </AppText>
          </View>
          {task.pinned ? <Ionicons name="pin" size={16} color={c.textSecondary} accessibilityLabel="Pinned" /> : null}
          {conflict ? <Ionicons name="warning" size={16} color={c.warning} style={{ marginLeft: 8 }} /> : null}
        </View>
      </GlassCard>
    </Pressable>
  );
}

