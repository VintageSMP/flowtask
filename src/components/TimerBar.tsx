import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { EXTEND_MINUTES, formatClock } from '@/features/timer/timer';
import { useActiveTimer } from '@/hooks/useTimer';
import { useTask } from '@/hooks/useData';
import { useTaskStore } from '@/store/taskStore';
import { useTimerStore } from '@/store/timerStore';
import { hexToRgba, radius, space, useTheme } from '@/theme';

import { AppText, tap, toast, type IconName } from './ui';

export const TAB_BAR_HEIGHT = 64;

/** Floating timer shown above the tab bar on every tab while a timer exists. */
export function TimerBar() {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const { timer, remainingMs, progress } = useActiveTimer();
  const task = useTask(timer?.taskId);
  if (!timer) return null;

  const title = task?.title ?? timer.title ?? 'Task';
  const finished = timer.status === 'finished';
  const paused = timer.status === 'paused';
  const { pause, resume, stop, extend } = useTimerStore.getState();

  const btn = (icon: IconName, label: string, onPress: () => void, tint: string = c.text) => (
    <Pressable
      key={label}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={6}
      onPress={() => {
        tap('select');
        onPress();
      }}
      style={[styles.btn, { backgroundColor: tint === c.textSecondary ? c.surfaceStrong : hexToRgba(tint, 0.18) }]}
    >
      <Ionicons name={icon} size={20} color={tint} />
    </Pressable>
  );

  const complete = () => {
    useTaskStore.getState().toggleTask(timer.taskId);
    stop();
    toast.show('Task completed');
  };

  return (
    <View
      pointerEvents="box-none"
      style={[styles.wrap, { bottom: Math.max(insets.bottom, 10) + TAB_BAR_HEIGHT + 8 }]}
    >
      <View
        accessibilityLiveRegion={finished ? 'polite' : 'none'}
        style={[
          styles.bar,
          {
            backgroundColor: c.scheme === 'dark' ? '#241A3D' : '#FFFFFF',
            borderColor: finished ? c.success : hexToRgba(c.accent, 0.55),
            shadowColor: c.shadow,
          },
        ]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Open task ${title}`}
          onPress={() => router.push({ pathname: '/task/[id]', params: { id: timer.taskId } })}
          style={styles.info}
        >
          <Ionicons name={finished ? 'alarm' : 'timer-outline'} size={22} color={finished ? c.success : c.accent} />
          <View style={{ flex: 1, marginLeft: 10 }}>
            <AppText variant="caption" color="secondary" numberOfLines={1}>
              {finished ? 'Time’s up' : paused ? 'Paused' : 'Focusing'} · {title}
            </AppText>
            <AppText
              accessibilityLabel={finished ? 'Time is up' : `${formatClock(remainingMs)} remaining`}
              style={{ fontFamily: 'Inter_700Bold', fontSize: 22, lineHeight: 28, fontVariant: ['tabular-nums'], color: finished ? c.success : c.text }}
            >
              {finished ? '00:00' : formatClock(remainingMs)}
            </AppText>
          </View>
        </Pressable>
        <View style={styles.actions}>
          {finished ? (
            <>
              {btn('checkmark', 'Mark task done', complete, c.success)}
              {btn('add', `Add ${EXTEND_MINUTES} minutes`, () => extend(EXTEND_MINUTES))}
              {btn('close', 'Dismiss timer', stop, c.textSecondary)}
            </>
          ) : (
            <>
              {btn(paused ? 'play' : 'pause', paused ? 'Resume timer' : 'Pause timer', paused ? () => resume() : () => pause(), c.accent)}
              {btn('add', `Add ${EXTEND_MINUTES} minutes`, () => extend(EXTEND_MINUTES))}
              {btn('stop', 'Stop timer', stop, c.textSecondary)}
            </>
          )}
        </View>
        <View style={[styles.track, { backgroundColor: hexToRgba(c.accent, 0.15) }]}>
          <View style={{ width: `${Math.round(progress * 100)}%`, height: '100%', backgroundColor: finished ? c.success : c.accent }} />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: space.lg, right: space.lg },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: radius.lg,
    borderWidth: 1,
    paddingLeft: space.md,
    paddingRight: space.sm,
    paddingTop: 8,
    paddingBottom: 12,
    overflow: 'hidden',
    shadowOpacity: 0.35,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
  },
  info: { flex: 1, flexDirection: 'row', alignItems: 'center' },
  actions: { flexDirection: 'row', gap: 6 },
  btn: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  track: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 4 },
});
