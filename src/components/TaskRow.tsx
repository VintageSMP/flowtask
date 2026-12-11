import { Ionicons } from '@expo/vector-icons';
import React, { memo, useRef } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import ReanimatedSwipeable, { type SwipeableMethods } from 'react-native-gesture-handler/ReanimatedSwipeable';
import Animated, { LinearTransition } from 'react-native-reanimated';

import { describeRecurrence } from '@/features/recurrence/recurrence';
import { toggleTimerForTask } from '@/features/timer/actions';
import { formatClock } from '@/features/timer/timer';
import { useActiveTimer } from '@/hooks/useTimer';
import { useTimerStore } from '@/store/timerStore';
import { formatDuration, formatShortDate, formatTime, isSameDay, parseISO, relativeDay } from '@/lib/dates';
import { hexToRgba, radius, useTheme } from '@/theme';
import type { Project, Task } from '@/types';

import { AppText, Checkbox, tap } from './ui';

interface Props {
  task: Task;
  project?: Project;
  now: Date;
  onToggle: (id: string) => void;
  onOpen: (id: string) => void;
  onDelete: (id: string) => void;
  /** Hide the project label (e.g. when the list is already filtered by project). */
  hideProject?: boolean;
}

function dueLabel(task: Task, now: Date): { text: string; overdue: boolean } | null {
  const due = parseISO(task.dueAt);
  if (!due) return null;
  const overdue = !task.completedAt && due.getTime() < now.getTime();
  const hasTime = due.getHours() !== 0 || due.getMinutes() !== 0;
  const day = relativeDay(due, now);
  return { text: hasTime ? `${day}, ${formatTime(due)}` : day, overdue };
}

function TaskRowImpl({ task, project, now, onToggle, onOpen, onDelete, hideProject }: Props) {
  const { c } = useTheme();
  const swipe = useRef<SwipeableMethods>(null);
  const done = !!task.completedAt;
  const due = dueLabel(task, now);
  const start = parseISO(task.scheduledStart);
  const subDone = task.subtasks.filter((s) => s.done).length;
  const accent = c.priority[task.priority];
  const timerStatus = useTimerStore((s) => (s.active?.taskId === task.id ? s.active.status : null));

  const action = (icon: 'checkmark' | 'trash', label: string, color: string, onPress: () => void) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => {
        tap('medium');
        swipe.current?.close();
        onPress();
      }}
      style={[styles.action, { backgroundColor: hexToRgba(color, 0.18), borderColor: hexToRgba(color, 0.5) }]}
    >
      <Ionicons name={icon} size={22} color={color} />
      <AppText variant="caption" style={{ color, marginTop: 2 }}>{label}</AppText>
    </Pressable>
  );

  return (
    <Animated.View layout={LinearTransition.duration(200)} style={{ marginBottom: 10 }}>
      <ReanimatedSwipeable
        ref={swipe}
        friction={2}
        overshootLeft={false}
        overshootRight={false}
        renderLeftActions={() => action('checkmark', done ? 'Reopen' : 'Done', c.success, () => onToggle(task.id))}
        renderRightActions={() => action('trash', 'Delete', c.danger, () => onDelete(task.id))}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${task.title}. ${done ? 'Completed' : 'Open'}. ${due ? due.text : ''}`}
          onPress={() => onOpen(task.id)}
          style={[styles.row, { backgroundColor: c.scheme === 'dark' ? '#17131F' : '#FFFFFF', borderColor: c.border }]}
        >
          <View style={[styles.bar, { backgroundColor: accent, opacity: done ? 0.3 : 1 }]} />
          <View style={{ marginRight: 12 }}>
            <Checkbox checked={done} onToggle={() => onToggle(task.id)} color={accent} label={`Mark ${task.title} ${done ? 'not done' : 'done'}`} />
          </View>
          <View style={{ flex: 1 }}>
            <AppText
              variant="bodyStrong"
              numberOfLines={2}
              style={done ? { textDecorationLine: 'line-through', color: c.textTertiary } : undefined}
            >
              {task.title}
            </AppText>
            <View style={styles.meta}>
              {due ? (
                <Meta icon="flag-outline" text={due.text} color={due.overdue ? c.danger : c.textSecondary} />
              ) : null}
              {start && !done ? (
                <Meta icon="time-outline" text={isSameDay(start, now) ? formatTime(start) : `${formatShortDate(start)} ${formatTime(start)}`} color={c.accent} />
              ) : null}
              <Meta icon="hourglass-outline" text={formatDuration(task.estimateMin)} color={c.textTertiary} />
              {timerStatus && !done ? <RowClock color={c.accent} /> : null}
              {task.subtasks.length > 0 ? <Meta icon="list-outline" text={`${subDone}/${task.subtasks.length}`} color={c.textTertiary} /> : null}
              {task.recurrence ? <Meta icon="repeat" text={describeRecurrence(task.recurrence).replace('Every ', '')} color={c.textTertiary} /> : null}
              {task.reminderMin !== null ? <Meta icon="notifications-outline" text="" color={c.textTertiary} /> : null}
              {project && !hideProject ? (
                <View style={[styles.projectTag, { backgroundColor: hexToRgba(project.color, 0.16) }]}>
                  <View style={[styles.dot, { backgroundColor: project.color }]} />
                  <AppText variant="caption" style={{ color: project.color }} numberOfLines={1}>{project.name}</AppText>
                </View>
              ) : null}
            </View>
          </View>
          {!done ? <RowTimerButton task={task} status={timerStatus} /> : null}
        </Pressable>
      </ReanimatedSwipeable>
    </Animated.View>
  );
}

/** Ticks every second, but is only mounted on the one row whose timer is active. */
function RowClock({ color }: { color: string }) {
  const { timer, remainingMs } = useActiveTimer();
  if (!timer) return null;
  return <Meta icon={timer.status === 'finished' ? 'alarm' : 'timer-outline'} text={timer.status === 'finished' ? 'Time’s up' : formatClock(remainingMs)} color={color} />;
}

function RowTimerButton({ task, status }: { task: Task; status: 'running' | 'paused' | 'finished' | null }) {
  const { c } = useTheme();
  const active = status === 'running';
  const label = active ? `Pause timer for ${task.title}` : status === 'paused' ? `Resume timer for ${task.title}` : `Start ${formatDuration(task.estimateMin)} timer for ${task.title}`;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={8}
      onPress={() => {
        tap('select');
        void toggleTimerForTask(task);
      }}
      style={[styles.timerBtn, { backgroundColor: active ? c.accent : c.accentSoft }]}
    >
      <Ionicons name={active ? 'pause' : 'play'} size={16} color={active ? c.onAccent : c.accent} style={active ? undefined : { marginLeft: 2 }} />
    </Pressable>
  );
}

function Meta({ icon, text, color }: { icon: React.ComponentProps<typeof Ionicons>['name']; text: string; color: string }) {
  return (
    <View style={styles.metaItem}>
      <Ionicons name={icon} size={13} color={color} />
      {text ? <AppText variant="caption" style={{ color, marginLeft: 4 }}>{text}</AppText> : null}
    </View>
  );
}

export const TaskRow = memo(TaskRowImpl);

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth * 2, paddingVertical: 14, paddingRight: 14, paddingLeft: 0, overflow: 'hidden' },
  bar: { width: 4, alignSelf: 'stretch', borderRadius: 2, marginRight: 12, marginVertical: -14, marginLeft: 0 },
  meta: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', marginTop: 6, gap: 10 },
  metaItem: { flexDirection: 'row', alignItems: 'center' },
  projectTag: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 8, maxWidth: 140 },
  dot: { width: 6, height: 6, borderRadius: 3, marginRight: 5 },
  timerBtn: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', marginLeft: 8 },
  action: { width: 84, marginHorizontal: 6, borderRadius: radius.lg, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
});
