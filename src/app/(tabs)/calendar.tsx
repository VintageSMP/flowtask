import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText, Chip, EmptyState, GlassCard, IconButton, Screen, tap } from '@/components/ui';
import { dayLoad, groupByDay, itemsFor, layoutBlocks, monthGrid, visibleRange, weekDays, type CalendarView } from '@/features/calendar/grid';
import { useNow, useProjectMap, useSettings, useTasks } from '@/hooks/useData';
import { addDays, addMonths, formatDuration, formatLongDate, formatMonthYear, formatShortDate, formatTime, formatWeekday, isSameDay, parseISO, startOfDay } from '@/lib/dates';
import { useTimerInset } from '@/hooks/useTimer';
import { TAB_INSET, hexToRgba, radius, space, useTheme } from '@/theme';
import type { Task } from '@/types';

import { AddFab } from './tasks';

const HOUR_H = 56;

export default function CalendarScreen() {
  const timerInset = useTimerInset();
  const insets = useSafeAreaInsets();
  const tasks = useTasks();
  const settings = useSettings();
  const now = useNow(60_000);
  const [view, setView] = useState<CalendarView>('month');
  const [anchor, setAnchor] = useState(() => startOfDay(new Date()));

  const grouped = useMemo(() => groupByDay(tasks), [tasks]);
  const today = startOfDay(now);

  const step = (dir: 1 | -1) => {
    tap('select');
    setAnchor((a) => (view === 'month' ? addMonths(a, dir) : view === 'week' ? addDays(a, 7 * dir) : addDays(a, dir)));
  };

  const title =
    view === 'month'
      ? formatMonthYear(anchor)
      : view === 'week'
        ? (() => {
            const w = weekDays(anchor, settings.weekStart);
            return `${formatShortDate(w[0])} – ${formatShortDate(w[6])}`;
          })()
        : formatLongDate(anchor);

  const addOnDay = (d: Date) => {
    const due = new Date(d);
    due.setHours(17, 0, 0, 0);
    return { due: due.toISOString() };
  };

  return (
    <View style={{ flex: 1 }}>
      <Screen bottomInset={TAB_INSET + timerInset}>
        <AppText variant="display">Calendar</AppText>

        <View style={{ flexDirection: 'row', marginTop: space.lg }}>
          {(['day', 'week', 'month'] as const).map((v) => (
            <Chip key={v} label={v[0].toUpperCase() + v.slice(1)} selected={view === v} onPress={() => setView(v)} />
          ))}
        </View>

        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: space.md, marginBottom: space.md }}>
          <IconButton icon="chevron-back" label="Previous" onPress={() => step(-1)} filled />
          <Pressable accessibilityRole="button" accessibilityLabel="Jump to today" onPress={() => setAnchor(today)} style={{ flex: 1, alignItems: 'center' }}>
            <AppText variant="heading" numberOfLines={1}>{title}</AppText>
            {!isSameDay(anchor, today) && view !== 'month' ? <AppText variant="caption" color="accent">Go to today</AppText> : null}
          </Pressable>
          <IconButton icon="chevron-forward" label="Next" onPress={() => step(1)} filled />
        </View>

        {view === 'month' ? (
          <MonthView anchor={anchor} grouped={grouped} today={today} weekStart={settings.weekStart} onSelect={(d) => setAnchor(d)} />
        ) : null}
        {view === 'week' ? <WeekStrip anchor={anchor} grouped={grouped} today={today} weekStart={settings.weekStart} onSelect={(d) => setAnchor(d)} /> : null}

        {view === 'week' ? (
          weekDays(anchor, settings.weekStart).map((d) => <DayAgenda key={d.getTime()} day={d} grouped={grouped} now={now} compact />)
        ) : view === 'day' ? (
          <DayTimeline day={anchor} grouped={grouped} now={now} />
        ) : (
          <>
            <AppText variant="heading" style={{ marginTop: space.xl, marginBottom: space.sm }}>{formatLongDate(anchor)}</AppText>
            <DayAgenda day={anchor} grouped={grouped} now={now} />
          </>
        )}
      </Screen>
      <AddFab bottom={insets.bottom + 92} params={addOnDay(anchor)} />
    </View>
  );
}

type Grouped = ReturnType<typeof groupByDay>;

function MonthView({ anchor, grouped, today, weekStart, onSelect }: { anchor: Date; grouped: Grouped; today: Date; weekStart: 0 | 1; onSelect: (d: Date) => void }) {
  const { c } = useTheme();
  const cells = useMemo(() => monthGrid(anchor, weekStart), [anchor, weekStart]);
  const header = cells.slice(0, 7);
  return (
    <GlassCard padding={space.sm}>
      <View style={{ flexDirection: 'row' }}>
        {header.map((d) => (
          <View key={d.getDay()} style={{ flex: 1, alignItems: 'center', paddingVertical: 6 }}>
            <AppText variant="caption" color="tertiary">{formatWeekday(d).slice(0, 2)}</AppText>
          </View>
        ))}
      </View>
      {Array.from({ length: 6 }, (_, row) => (
        <View key={row} style={{ flexDirection: 'row' }}>
          {cells.slice(row * 7, row * 7 + 7).map((d) => {
            const inMonth = d.getMonth() === anchor.getMonth();
            const selected = isSameDay(d, anchor);
            const isToday = isSameDay(d, today);
            const load = dayLoad(grouped, d);
            const hasDeadline = itemsFor(grouped, d).deadlines.some((t) => !t.completedAt);
            return (
              <Pressable
                key={d.getTime()}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                accessibilityLabel={`${formatLongDate(d)}, ${load} ${load === 1 ? 'task' : 'tasks'}`}
                onPress={() => {
                  tap('select');
                  onSelect(d);
                }}
                style={{ flex: 1, height: 52, alignItems: 'center', justifyContent: 'center' }}
              >
                <View style={{ width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: selected ? c.accent : 'transparent', borderWidth: isToday && !selected ? 1.5 : 0, borderColor: c.accent }}>
                  <AppText variant="bodyStrong" style={{ color: selected ? '#fff' : inMonth ? c.text : c.textTertiary, opacity: inMonth ? 1 : 0.5 }}>{d.getDate()}</AppText>
                </View>
                <View style={{ flexDirection: 'row', height: 5, marginTop: 1 }}>
                  {load > 0 ? <View style={{ width: 5, height: 5, borderRadius: 3, backgroundColor: c.accent, marginHorizontal: 1 }} /> : null}
                  {load > 2 ? <View style={{ width: 5, height: 5, borderRadius: 3, backgroundColor: c.accent, marginHorizontal: 1 }} /> : null}
                  {hasDeadline ? <View style={{ width: 5, height: 5, borderRadius: 3, backgroundColor: c.warning, marginHorizontal: 1 }} /> : null}
                </View>
              </Pressable>
            );
          })}
        </View>
      ))}
      <View style={{ flexDirection: 'row', justifyContent: 'center', paddingVertical: 6, gap: 16 }}>
        <Legend color={c.accent} label="Planned" />
        <Legend color={c.warning} label="Deadline" />
      </View>
    </GlassCard>
  );
}

function Legend({ color, label }: { color: string; label: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
      <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: color, marginRight: 6 }} />
      <AppText variant="caption" color="tertiary">{label}</AppText>
    </View>
  );
}

function WeekStrip({ anchor, grouped, today, weekStart, onSelect }: { anchor: Date; grouped: Grouped; today: Date; weekStart: 0 | 1; onSelect: (d: Date) => void }) {
  const { c } = useTheme();
  const days = weekDays(anchor, weekStart);
  const max = Math.max(1, ...days.map((d) => dayLoad(grouped, d)));
  return (
    <GlassCard padding={space.sm}>
      <View style={{ flexDirection: 'row' }}>
        {days.map((d) => {
          const load = dayLoad(grouped, d);
          const isToday = isSameDay(d, today);
          const selected = isSameDay(d, anchor);
          return (
            <Pressable
              key={d.getTime()}
              accessibilityRole="button"
              accessibilityLabel={`${formatLongDate(d)}, ${load} tasks`}
              accessibilityState={{ selected }}
              onPress={() => {
                tap('select');
                onSelect(d);
              }}
              style={{ flex: 1, alignItems: 'center', paddingVertical: 8, borderRadius: radius.md, backgroundColor: selected ? c.accentSoft : 'transparent' }}
            >
              <AppText variant="caption" color="tertiary">{formatWeekday(d).slice(0, 3)}</AppText>
              <AppText variant="heading" style={{ color: isToday ? c.accent : c.text }}>{d.getDate()}</AppText>
              <View style={{ height: 34, justifyContent: 'flex-end', marginTop: 4 }}>
                <View style={{ width: 8, height: Math.max(load > 0 ? 6 : 2, (load / max) * 34), borderRadius: 4, backgroundColor: load > 0 ? c.accent : c.border }} />
              </View>
            </Pressable>
          );
        })}
      </View>
    </GlassCard>
  );
}

function Row({ task, kind, now }: { task: Task; kind: 'slot' | 'deadline'; now: Date }) {
  const { c } = useTheme();
  const projects = useProjectMap();
  const color = (task.projectId ? projects.get(task.projectId)?.color : undefined) ?? c.priority[task.priority];
  const s = parseISO(task.scheduledStart);
  const e = parseISO(task.scheduledEnd);
  const d = parseISO(task.dueAt);
  const overdue = kind === 'deadline' && !task.completedAt && !!d && d.getTime() < now.getTime();
  const label = kind === 'slot' && s && e ? `${formatTime(s)} – ${formatTime(e)}` : d ? `Due ${formatTime(d)}` : '';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${task.title}, ${label}`}
      onPress={() => router.push({ pathname: '/task/[id]', params: { id: task.id } })}
      style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 10 }}
    >
      <View style={{ width: 4, alignSelf: 'stretch', borderRadius: 2, backgroundColor: color, marginRight: 12, opacity: task.completedAt ? 0.35 : 1 }} />
      <Ionicons name={kind === 'deadline' ? 'flag' : 'time-outline'} size={16} color={overdue ? c.danger : kind === 'deadline' ? c.warning : c.textSecondary} style={{ marginRight: 8 }} />
      <View style={{ flex: 1 }}>
        <AppText variant="bodyStrong" numberOfLines={1} style={task.completedAt ? { textDecorationLine: 'line-through', color: c.textTertiary } : undefined}>{task.title}</AppText>
        <AppText variant="caption" color={overdue ? 'danger' : 'tertiary'}>{label} · {formatDuration(task.estimateMin)}</AppText>
      </View>
    </Pressable>
  );
}

function DayAgenda({ day, grouped, now, compact = false }: { day: Date; grouped: Grouped; now: Date; compact?: boolean }) {
  const { c } = useTheme();
  const items = itemsFor(grouped, day);
  // A task with a slot and a deadline on the same day is shown once, as a slot.
  const slotIds = new Set(items.scheduled.map((t) => t.id));
  const deadlines = items.deadlines.filter((t) => !slotIds.has(t.id));
  const empty = items.scheduled.length === 0 && deadlines.length === 0;
  if (compact && empty) return null;
  return (
    <View style={{ marginTop: compact ? space.lg : 0 }}>
      {compact ? (
        <AppText variant="label" color={isSameDay(day, now) ? 'accent' : 'tertiary'} style={{ textTransform: 'uppercase', marginBottom: 2 }}>
          {formatWeekday(day, 'long')} {day.getDate()}
        </AppText>
      ) : null}
      {empty ? (
        <EmptyState icon="calendar-clear-outline" title="A free day" message="Nothing is planned or due. Tap + to add a task for this day." />
      ) : (
        <GlassCard padding={space.md}>
          {items.scheduled.map((t, i) => (
            <View key={t.id} style={{ borderTopWidth: i === 0 ? 0 : 1, borderTopColor: c.border }}>
              <Row task={t} kind="slot" now={now} />
            </View>
          ))}
          {deadlines.map((t, i) => (
            <View key={t.id} style={{ borderTopWidth: items.scheduled.length === 0 && i === 0 ? 0 : 1, borderTopColor: c.border }}>
              <Row task={t} kind="deadline" now={now} />
            </View>
          ))}
        </GlassCard>
      )}
    </View>
  );
}

function DayTimeline({ day, grouped, now }: { day: Date; grouped: Grouped; now: Date }) {
  const { c } = useTheme();
  const items = itemsFor(grouped, day);
  const { startHour, endHour } = visibleRange(items.scheduled);
  const blocks = useMemo(() => layoutBlocks(items.scheduled, day, startHour * 60), [items.scheduled, day, startHour]);
  const slotIds = new Set(items.scheduled.map((t) => t.id));
  const deadlines = items.deadlines.filter((t) => !slotIds.has(t.id));
  const hours = Array.from({ length: endHour - startHour }, (_, i) => startHour + i);
  const [width, setWidth] = useState(0);
  const gutter = 48;
  const nowMin = isSameDay(day, now) ? now.getHours() * 60 + now.getMinutes() : null;

  return (
    <View>
      {deadlines.length > 0 ? (
        <GlassCard padding={space.md} style={{ marginBottom: space.md }}>
          <AppText variant="label" color="tertiary" style={{ textTransform: 'uppercase', marginBottom: 2 }}>Deadlines</AppText>
          {deadlines.map((t) => (
            <Row key={t.id} task={t} kind="deadline" now={now} />
          ))}
        </GlassCard>
      ) : null}
      <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={{ height: hours.length * HOUR_H }}>
        {hours.map((h, i) => (
          <View key={h} style={{ position: 'absolute', top: i * HOUR_H, left: 0, right: 0, height: HOUR_H, flexDirection: 'row' }}>
            <AppText variant="caption" color="tertiary" style={{ width: gutter, marginTop: -7 }}>{formatTime(new Date(2000, 0, 1, h))}</AppText>
            <View style={{ flex: 1, borderTopWidth: 1, borderTopColor: c.border }} />
          </View>
        ))}
        {width > 0
          ? blocks.map((b) => {
              const colW = (width - gutter - 4) / b.cols;
              return (
                <Pressable
                  key={b.task.id}
                  accessibilityRole="button"
                  accessibilityLabel={`${b.task.title}, ${formatTime(parseISO(b.task.scheduledStart) as Date)}`}
                  onPress={() => router.push({ pathname: '/task/[id]', params: { id: b.task.id } })}
                  style={{
                    position: 'absolute',
                    top: (b.top / 60) * HOUR_H + 1,
                    left: gutter + b.col * colW,
                    width: colW - 4,
                    height: Math.max(22, (b.height / 60) * HOUR_H - 2),
                    borderRadius: 10,
                    padding: 6,
                    overflow: 'hidden',
                    backgroundColor: hexToRgba(c.priority[b.task.priority], 0.22),
                    borderLeftWidth: 3,
                    borderLeftColor: c.priority[b.task.priority],
                    opacity: b.task.completedAt ? 0.5 : 1,
                  }}
                >
                  <AppText variant="caption" numberOfLines={2} style={{ color: c.text, fontFamily: 'Inter_600SemiBold' }}>{b.task.title}</AppText>
                </Pressable>
              );
            })
          : null}
        {nowMin !== null && nowMin >= startHour * 60 && nowMin <= endHour * 60 ? (
          <View pointerEvents="none" style={{ position: 'absolute', left: gutter - 6, right: 0, top: ((nowMin - startHour * 60) / 60) * HOUR_H, flexDirection: 'row', alignItems: 'center' }}>
            <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: c.danger }} />
            <View style={{ flex: 1, height: 2, backgroundColor: c.danger }} />
          </View>
        ) : null}
      </View>
      {blocks.length === 0 && deadlines.length === 0 ? (
        <AppText color="tertiary" align="center" style={{ marginTop: space.lg }}>Nothing planned for this day.</AppText>
      ) : null}
    </View>
  );
}
