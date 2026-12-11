import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { View } from 'react-native';

import { startTimerForTask, toggleTimerForTask } from '@/features/timer/actions';
import { EXTEND_MINUTES, formatClock } from '@/features/timer/timer';
import { formatDuration } from '@/lib/dates';
import { useActiveTimer } from '@/hooks/useTimer';
import { useTaskStore } from '@/store/taskStore';
import { useTimerStore } from '@/store/timerStore';
import { space, useTheme } from '@/theme';
import type { Task } from '@/types';

import { AppText, Button, GlassCard, toast } from './ui';

/** Timer section of the task editor. `minutes` is the length shown on screen (the current estimate). */
export function TimerCard({ task, minutes }: { task: Pick<Task, 'id' | 'title' | 'estimateMin'>; minutes: number }) {
  const { c } = useTheme();
  const { timer, remainingMs, progress } = useActiveTimer();
  const mine = timer && timer.taskId === task.id ? timer : null;
  const finished = mine?.status === 'finished';
  const paused = mine?.status === 'paused';
  const { extend, stop } = useTimerStore.getState();
  const startNew = () => void startTimerForTask({ ...task }, minutes);

  return (
    <GlassCard padding={space.lg} style={{ marginBottom: space.sm }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: mine ? space.sm : space.md }}>
        <Ionicons name={finished ? 'alarm' : 'timer-outline'} size={18} color={finished ? c.success : c.accent} style={{ marginRight: 10 }} />
        <AppText variant="bodyStrong">Focus timer</AppText>
      </View>

      {mine ? (
        <>
          <AppText
            align="center"
            accessibilityLabel={finished ? 'Time is up' : `${formatClock(remainingMs)} remaining`}
            style={{ fontFamily: 'Inter_700Bold', fontSize: 52, lineHeight: 62, fontVariant: ['tabular-nums'], color: finished ? c.success : c.text }}
          >
            {finished ? '00:00' : formatClock(remainingMs)}
          </AppText>
          <AppText align="center" variant="caption" color="secondary" style={{ marginBottom: space.md }}>
            {finished ? 'Time’s up. Nice work.' : paused ? 'Paused' : `of ${formatDuration(Math.round(mine.totalMs / 60000))}`}
          </AppText>
          <View style={{ height: 6, borderRadius: 3, backgroundColor: c.surface, overflow: 'hidden', marginBottom: space.lg }}>
            <View style={{ width: `${Math.round(progress * 100)}%`, height: '100%', backgroundColor: finished ? c.success : c.accent }} />
          </View>
          {finished ? (
            <View style={{ gap: 10 }}>
              <Button
                title="Mark task done"
                icon="checkmark"
                onPress={() => {
                  useTaskStore.getState().toggleTask(task.id);
                  stop();
                  toast.show('Task completed');
                }}
              />
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <Button title={`+${EXTEND_MINUTES} min`} kind="secondary" icon="add" style={{ flex: 1 }} onPress={() => extend(EXTEND_MINUTES)} />
                <Button title="Dismiss" kind="ghost" style={{ flex: 1 }} onPress={stop} />
              </View>
            </View>
          ) : (
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Button title={paused ? 'Resume' : 'Pause'} icon={paused ? 'play' : 'pause'} style={{ flex: 1.4 }} onPress={() => void toggleTimerForTask(task)} />
              <Button title={`+${EXTEND_MINUTES}`} kind="secondary" icon="add" style={{ flex: 1 }} accessibilityLabel={`Add ${EXTEND_MINUTES} minutes`} onPress={() => extend(EXTEND_MINUTES)} />
              <Button title="Stop" kind="secondary" icon="stop" style={{ flex: 1 }} onPress={stop} />
            </View>
          )}
        </>
      ) : (
        <>
          {timer ? (
            <AppText variant="caption" color="secondary" style={{ marginBottom: space.md }} numberOfLines={2}>
              A timer is running on “{timer.title}”. Starting this one will replace it.
            </AppText>
          ) : (
            <AppText variant="caption" color="secondary" style={{ marginBottom: space.md }}>
              Counts down your estimate and alerts you when time is up, even if the app is closed.
            </AppText>
          )}
          <Button title={`Start ${formatDuration(minutes)} timer`} icon="play" accessibilityLabel="Start timer" onPress={startNew} />
        </>
      )}
    </GlassCard>
  );
}
