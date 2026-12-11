import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { View } from 'react-native';

import { BarChart, DonutChart, HourStrip, TrendChart, type BarDatum } from '@/components/charts';
import { AppText, Button, Chip, EmptyState, GlassCard, ProBadge, Screen, SectionHeader } from '@/components/ui';
import { FEATURE_LABELS, FREE_LIMITS, allowedAnalyticsDays, canUse, type Feature } from '@/features/billing/entitlements';
import {
  buildInsights,
  completedByPriority,
  completedByProject,
  completionTrend,
  completionsByHour,
  currentStreak,
  dailyBuckets,
  formatHour,
  movingAverage,
  rangeStats,
  weeklyBuckets,
} from '@/features/stats/stats';
import { useEntitlement, useNow, useProjects, useSettings, useTasks } from '@/hooks/useData';
import { formatDuration, formatShortDate, formatWeekday } from '@/lib/dates';
import { useTimerInset } from '@/hooks/useTimer';
import { TAB_INSET, space, useTheme } from '@/theme';

type RangeId = 'daily' | 'weekly' | 'monthly' | 'quarter';

const RANGES: Record<RangeId, { label: string; days: number }> = {
  daily: { label: 'Daily', days: 7 },
  weekly: { label: 'Weekly', days: 28 },
  monthly: { label: 'Monthly', days: 30 },
  quarter: { label: '90 days', days: 90 },
};

export default function AnalyticsScreen() {
  const timerInset = useTimerInset();
  const { c } = useTheme();
  const tasks = useTasks();
  const projects = useProjects();
  const settings = useSettings();
  const entitlement = useEntitlement();
  const now = useNow(60_000);
  const [range, setRange] = useState<RangeId>('daily');

  const requested = RANGES[range].days;
  const days = allowedAnalyticsDays(requested, entitlement);
  const locked = days < requested;
  const isPro = canUse('advancedAnalytics', entitlement);

  const stats = useMemo(() => rangeStats(tasks, days, now), [tasks, days, now]);
  const trend = useMemo(() => completionTrend(tasks, days, now), [tasks, days, now]);
  const streak = useMemo(() => currentStreak(tasks, now), [tasks, now]);
  const hasAnyDone = useMemo(() => tasks.some((t) => t.completedAt), [tasks]);

  const bars = useMemo<BarDatum[]>(() => {
    if (range === 'weekly' || range === 'quarter') {
      const weeks = range === 'weekly' ? 4 : 13;
      return weeklyBuckets(tasks, weeks, now, settings.weekStart).map((w) => ({
        label: formatShortDate(w.start),
        value: w.completed,
        detail: `Week of ${formatShortDate(w.start)}`,
      }));
    }
    return dailyBuckets(tasks, days, now).map((b) => ({
      label: days <= 7 ? formatWeekday(b.date).slice(0, 3) : String(b.date.getDate()),
      value: b.completed,
      detail: `${formatWeekday(b.date)} ${formatShortDate(b.date)}`,
    }));
  }, [tasks, range, days, now, settings.weekStart]);

  const labelEvery = bars.length > 20 ? 5 : bars.length > 10 ? 2 : 1;
  const minutesBars = useMemo<BarDatum[]>(
    () =>
      dailyBuckets(tasks, Math.min(days, 30), now).map((b) => ({
        label: days <= 7 ? formatWeekday(b.date).slice(0, 3) : String(b.date.getDate()),
        value: Math.round(b.minutes / 6) / 10, // hours, 1 decimal
        detail: `${formatWeekday(b.date)} ${formatShortDate(b.date)}`,
      })),
    [tasks, days, now],
  );
  const dailyForTrend = useMemo(() => dailyBuckets(tasks, Math.min(days, 30), now), [tasks, days, now]);
  const trendData = useMemo<BarDatum[]>(
    () => dailyForTrend.map((b) => ({ label: formatShortDate(b.date), value: b.completed, detail: `${formatWeekday(b.date)} ${formatShortDate(b.date)}` })),
    [dailyForTrend],
  );
  const average = useMemo(() => movingAverage(dailyForTrend.map((b) => b.completed), 7), [dailyForTrend]);

  const projectSlices = useMemo(
    () => completedByProject(tasks, projects, days, now).slice(0, 6).map((p) => ({ label: p.name, value: p.completed, color: p.color })),
    [tasks, projects, days, now],
  );
  const priority = useMemo(() => completedByPriority(tasks, days, now), [tasks, days, now]);
  const priorityTotal = Object.values(priority).reduce((a, b) => a + b, 0);
  const hours = useMemo(() => completionsByHour(tasks, days, now), [tasks, days, now]);
  const insights = useMemo(() => buildInsights(tasks, now, 30), [tasks, now]);

  return (
    <Screen bottomInset={TAB_INSET + timerInset}>
      <AppText variant="display">Insights</AppText>

      <View style={{ flexDirection: 'row', marginTop: space.lg, flexWrap: 'wrap', rowGap: 4 }}>
        {(Object.keys(RANGES) as RangeId[]).map((id) => (
          <Chip
            key={id}
            label={RANGES[id].label}
            selected={range === id}
            locked={allowedAnalyticsDays(RANGES[id].days, entitlement) < RANGES[id].days}
            onPress={() => setRange(id)}
          />
        ))}
      </View>

      {locked ? (
        <GlassCard style={{ marginTop: space.md }} onPress={() => router.push('/paywall')}>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Ionicons name="lock-closed" size={18} color={c.accent} style={{ marginRight: 10 }} />
            <AppText style={{ flex: 1 }} color="secondary">
              Free shows the last {FREE_LIMITS.analyticsDays} days. Pro unlocks the full 90-day history.
            </AppText>
            <ProBadge />
          </View>
        </GlassCard>
      ) : null}

      {!hasAnyDone ? (
        <GlassCard style={{ marginTop: space.lg }}>
          <EmptyState icon="stats-chart-outline" title="No data yet" message="Complete a few tasks and your charts will come alive here." />
        </GlassCard>
      ) : (
        <>
          <View style={{ flexDirection: 'row', gap: 10, marginTop: space.lg }}>
            <Metric label="Completed" value={String(stats.completed)} sub={trend === null ? 'no prior data' : `${trend > 0 ? '+' : ''}${trend}% vs before`} tone={trend === null ? 'neutral' : trend >= 0 ? 'good' : 'bad'} />
            <Metric label="Completion rate" value={`${stats.rate}%`} sub={stats.missed > 0 ? `${stats.missed} missed` : 'nothing missed'} tone={stats.missed > 0 ? 'bad' : 'good'} />
          </View>
          <View style={{ flexDirection: 'row', gap: 10, marginTop: 10 }}>
            <Metric label="Focus time" value={formatDuration(stats.focusMinutes)} sub="estimated, completed" tone="neutral" />
            <Metric label="Avg per day" value={String(stats.avgPerDay)} sub={`${streak}-day streak`} tone="neutral" />
          </View>

          <SectionHeader title={range === 'weekly' || range === 'quarter' ? 'Completed per week' : 'Completed per day'} />
          <GlassCard>
            <BarChart data={bars} labelEvery={labelEvery} />
          </GlassCard>

          {range !== 'weekly' ? (
            <>
              <SectionHeader title="Productivity trend" />
              <GlassCard>
                <TrendChart data={trendData} secondary={average} />
                <AppText variant="caption" color="tertiary" style={{ marginTop: 8 }}>Dashed line: 7-day average</AppText>
              </GlassCard>
            </>
          ) : null}

          <SectionHeader title="Focus hours per day" />
          <GlassCard>
            <BarChart data={minutesBars} unit="h" labelEvery={minutesBars.length > 20 ? 5 : minutesBars.length > 10 ? 2 : 1} />
          </GlassCard>

          <SectionHeader title="Advanced" />
          {isPro ? (
            <>
              <GlassCard style={{ marginBottom: space.md }}>
                <AppText variant="bodyStrong" style={{ marginBottom: space.md }}>By project</AppText>
                {projectSlices.length ? <DonutChart data={projectSlices} /> : <AppText color="tertiary">No completed tasks in this period.</AppText>}
              </GlassCard>
              <GlassCard style={{ marginBottom: space.md }}>
                <AppText variant="bodyStrong" style={{ marginBottom: space.md }}>By priority</AppText>
                {priorityTotal > 0 ? (
                  <DonutChart
                    data={[
                      { label: 'Urgent', value: priority.urgent, color: c.priority.urgent },
                      { label: 'High', value: priority.high, color: c.priority.high },
                      { label: 'Medium', value: priority.medium, color: c.priority.medium },
                      { label: 'Low', value: priority.low, color: c.priority.low },
                    ].filter((d) => d.value > 0)}
                  />
                ) : (
                  <AppText color="tertiary">No completed tasks in this period.</AppText>
                )}
              </GlassCard>
              <GlassCard style={{ marginBottom: space.md }}>
                <AppText variant="bodyStrong" style={{ marginBottom: space.md }}>Most productive hours</AppText>
                <HourStrip hours={hours} format={formatHour} />
              </GlassCard>
              <GlassCard>
                <AppText variant="bodyStrong" style={{ marginBottom: space.sm }}>Insights</AppText>
                {insights.map((line, i) => (
                  <View key={i} style={{ flexDirection: 'row', marginTop: 8 }}>
                    <Ionicons name="bulb-outline" size={16} color={c.accent} style={{ marginRight: 10, marginTop: 2 }} />
                    <AppText color="secondary" style={{ flex: 1 }}>{line}</AppText>
                  </View>
                ))}
              </GlassCard>
            </>
          ) : (
            <>
              <LockedCard feature="advancedAnalytics" />
              <View style={{ height: space.md }} />
              <LockedCard feature="productivityInsights" />
            </>
          )}
        </>
      )}
    </Screen>
  );
}

function Metric({ label, value, sub, tone }: { label: string; value: string; sub: string; tone: 'good' | 'bad' | 'neutral' }) {
  const { c } = useTheme();
  return (
    <GlassCard style={{ flex: 1 }} padding={space.lg}>
      <AppText variant="caption" color="tertiary">{label}</AppText>
      <AppText variant="title" style={{ marginTop: 4 }}>{value}</AppText>
      <AppText variant="caption" style={{ color: tone === 'good' ? c.success : tone === 'bad' ? c.danger : c.textTertiary, marginTop: 2 }}>{sub}</AppText>
    </GlassCard>
  );
}

function LockedCard({ feature }: { feature: Feature }) {
  const { c } = useTheme();
  const f = FEATURE_LABELS[feature];
  return (
    <GlassCard onPress={() => router.push('/paywall')}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: c.accentSoft, alignItems: 'center', justifyContent: 'center', marginRight: 12 }}>
          <Ionicons name="lock-closed" size={18} color={c.accent} />
        </View>
        <View style={{ flex: 1 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <AppText variant="bodyStrong">{f.title}</AppText>
            <ProBadge />
          </View>
          <AppText variant="caption" color="secondary" style={{ marginTop: 2 }}>{f.description}</AppText>
        </View>
        <Ionicons name="chevron-forward" size={18} color={c.textTertiary} />
      </View>
      <Button title="See FlowTask Pro" kind="secondary" small onPress={() => router.push('/paywall')} style={{ marginTop: space.md }} />
    </GlassCard>
  );
}
