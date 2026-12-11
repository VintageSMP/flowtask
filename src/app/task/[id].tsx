import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import React, { useMemo, useRef, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DateTimeField, Stepper, TextField } from '@/components/forms';
import { TimerCard } from '@/components/TimerCard';
import { AppText, Button, Checkbox, Chip, GlassCard, IconButton, SectionHeader, tap, toast } from '@/components/ui';
import { projectLimitReached } from '@/features/billing/entitlements';
import { describeRecurrence } from '@/features/recurrence/recurrence';
import { conflictsWith } from '@/features/scheduler/scheduler';
import {
  ESTIMATE_PRESETS,
  LIMITS,
  REMINDER_OPTIONS,
  draftFromTask,
  draftToNewTask,
  draftToPatch,
  emptyDraft,
  isDraftDirty,
  newSubtask,
  validateDraft,
  type DraftErrors,
  type TaskDraft,
} from '@/features/tasks/draft';
import { useEntitlement, useProjects, useTask, useTasks } from '@/hooks/useData';
import { MIN, formatDuration, formatShortDate, formatTime, formatWeekday, parseISO } from '@/lib/dates';
import { useTaskStore } from '@/store/taskStore';
import { PRIORITIES, type Priority, type RecurrenceFreq } from '@/types';
import { space, useTheme } from '@/theme';

const PRIORITY_LABEL: Record<Priority, string> = { low: 'Low', medium: 'Medium', high: 'High', urgent: 'Urgent' };
const WEEKDAYS = [
  { d: 1, l: 'M' },
  { d: 2, l: 'T' },
  { d: 3, l: 'W' },
  { d: 4, l: 'T' },
  { d: 5, l: 'F' },
  { d: 6, l: 'S' },
  { d: 0, l: 'S' },
];

const fmtDateTime = (d: Date) => `${formatShortDate(d)}, ${formatTime(d)}`;

export default function TaskEditor() {
  const { id, due, start } = useLocalSearchParams<{ id: string; due?: string; start?: string }>();
  const isNew = id === 'new';
  const existing = useTask(isNew ? undefined : id);
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const projects = useProjects();
  const allTasks = useTasks();
  const entitlement = useEntitlement();
  const store = useTaskStore.getState;

  const initial = useMemo<TaskDraft>(() => {
    if (existing) return draftFromTask(existing);
    const dueAt = parseISO(due ?? null);
    const startAt = parseISO(start ?? null);
    return emptyDraft({ dueAt, startAt });
    // Only compute once per open: later store updates must not wipe what the user is typing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const [draft, setDraft] = useState<TaskDraft>(initial);
  const [errors, setErrors] = useState<DraftErrors>({});
  const [newSub, setNewSub] = useState('');
  const subRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const set = <K extends keyof TaskDraft>(k: K, v: TaskDraft[K]) => setDraft((d) => ({ ...d, [k]: v }));

  const categories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const t of allTasks) if (t.category) counts.set(t.category, (counts.get(t.category) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k).slice(0, 8);
  }, [allTasks]);

  // Warn (don't block) when a hand-picked time collides with another task.
  const clash = useMemo(() => {
    if (!draft.startAt) return [];
    const end = new Date(draft.startAt.getTime() + Math.max(5, draft.estimateMin) * MIN);
    return conflictsWith(allTasks, draft.startAt, end, existing?.id);
  }, [draft.startAt, draft.estimateMin, allTasks, existing?.id]);

  if (!isNew && !existing) {
    return (
      <View style={{ flex: 1, backgroundColor: c.bg, alignItems: 'center', justifyContent: 'center', padding: space.xl }}>
        <AppText variant="heading">This task no longer exists</AppText>
        <Button title="Close" onPress={() => router.back()} style={{ marginTop: space.lg, minWidth: 160 }} />
      </View>
    );
  }

  const close = () => {
    if (isDraftDirty(draft, initial)) {
      Alert.alert('Discard changes?', 'Your edits to this task have not been saved.', [
        { text: 'Keep editing', style: 'cancel' },
        { text: 'Discard', style: 'destructive', onPress: () => router.back() },
      ]);
    } else router.back();
  };

  const save = () => {
    const errs = validateDraft(draft);
    setErrors(errs);
    if (Object.keys(errs).length > 0) {
      tap('medium');
      toast.error(Object.values(errs)[0] as string);
      return;
    }
    if (existing) store().updateTask(existing.id, draftToPatch(draft, existing));
    else store().addTask(draftToNewTask(draft));
    tap('success');
    router.back();
  };

  const remove = () => {
    if (!existing) return;
    const removed = store().deleteTask(existing.id);
    router.back();
    if (removed) toast.show('Task deleted', { actionLabel: 'Undo', onAction: () => store().restoreTask(removed.id) });
  };

  const addProject = () => {
    if (projectLimitReached(projects.length, entitlement)) {
      router.push('/paywall');
      return;
    }
    router.push('/projects');
  };

  const addSubtask = () => {
    const title = newSub.trim();
    if (!title) return;
    if (draft.subtasks.length >= LIMITS.subtasks) {
      toast.error(`At most ${LIMITS.subtasks} subtasks.`);
      return;
    }
    set('subtasks', [...draft.subtasks, newSubtask(title)]);
    setNewSub('');
    subRef.current?.focus();
  };

  const setRepeatFreq = (freq: RecurrenceFreq | null) => {
    if (!freq) return set('repeat', null);
    const cur = draft.repeat;
    const weekdays = freq === 'weekly' ? (cur?.weekdays.length ? cur.weekdays : [(draft.dueAt ?? new Date()).getDay()]) : [];
    set('repeat', { freq, interval: cur?.interval ?? 1, weekdays, until: cur?.until ?? null });
  };

  const toggleWeekday = (d: number) => {
    if (!draft.repeat) return;
    const has = draft.repeat.weekdays.includes(d);
    if (has && draft.repeat.weekdays.length === 1) return; // keep at least one day
    set('repeat', { ...draft.repeat, weekdays: has ? draft.repeat.weekdays.filter((x) => x !== d) : [...draft.repeat.weekdays, d] });
  };

  const repeatPreview = draft.repeat
    ? describeRecurrence({ freq: draft.repeat.freq, interval: draft.repeat.interval, weekdays: draft.repeat.weekdays })
    : null;

  return (
    <View style={{ flex: 1, backgroundColor: c.scheme === 'dark' ? '#0C0619' : '#F5F3FB' }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.lg, paddingTop: Platform.OS === 'ios' ? space.lg : insets.top + space.sm, paddingBottom: space.sm }}>
        <IconButton icon="close" label="Close" onPress={close} filled />
        <AppText variant="heading">{isNew ? 'New task' : 'Edit task'}</AppText>
        <Button title="Save" small onPress={save} style={{ minWidth: 76 }} />
      </View>

      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: space.lg, paddingBottom: insets.bottom + 120 }} showsVerticalScrollIndicator={false}>
          <TextField
            label="Title"
            placeholder="What needs to get done?"
            value={draft.title}
            onChangeText={(v) => {
              set('title', v);
              if (errors.title) setErrors((e) => ({ ...e, title: undefined }));
            }}
            error={errors.title}
            maxLength={LIMITS.title + 20}
            autoFocus={isNew}
            returnKeyType="done"
          />
          <TextField label="Notes" placeholder="Add details" value={draft.notes} onChangeText={(v) => set('notes', v)} multiline maxLength={LIMITS.notes} />

          {existing && !existing.completedAt ? <TimerCard task={{ id: existing.id, title: draft.title.trim() || existing.title, estimateMin: existing.estimateMin }} minutes={draft.estimateMin} /> : null}

          <SectionHeader title="Priority" />
          <View style={{ flexDirection: 'row' }}>
            {PRIORITIES.map((p) => (
              <Chip key={p} label={PRIORITY_LABEL[p]} selected={draft.priority === p} color={c.priority[p]} onPress={() => set('priority', p)} />
            ))}
          </View>

          <SectionHeader title="Project" />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled">
            <Chip label="None" selected={draft.projectId === null} onPress={() => set('projectId', null)} />
            {projects.map((p) => (
              <Chip key={p.id} label={p.name} selected={draft.projectId === p.id} color={p.color} onPress={() => set('projectId', p.id)} />
            ))}
            <Chip label="New project" icon="add" onPress={addProject} locked={projectLimitReached(projects.length, entitlement)} />
          </ScrollView>

          <SectionHeader title="Category" />
          <TextField placeholder="e.g. Deep work, Errands" value={draft.category} onChangeText={(v) => set('category', v)} maxLength={LIMITS.category} />
          {categories.length > 0 ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={{ marginTop: -4, marginBottom: space.sm }}>
              {categories.map((k) => (
                <Chip key={k} label={k} selected={draft.category.trim().toLowerCase() === k.toLowerCase()} onPress={() => set('category', k)} />
              ))}
            </ScrollView>
          ) : null}

          <SectionHeader title="Time" />
          <DateTimeField label="Deadline date" icon="flag-outline" mode="date" value={draft.dueAt} onChange={(d) => set('dueAt', d ? withTimeOf(d, draft.dueAt) : null)} format={(d) => `${formatWeekday(d)} ${formatShortDate(d)}`} />
          {draft.dueAt ? (
            <DateTimeField label="Deadline time" icon="alarm-outline" mode="time" value={draft.dueAt} onChange={(d) => d && set('dueAt', d)} format={formatTime} clearable={false} />
          ) : null}
          <GlassCard padding={space.md} style={{ marginBottom: space.sm }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <Ionicons name="hourglass-outline" size={18} color={c.textSecondary} style={{ marginRight: 10 }} />
                <AppText color="secondary">Estimated time</AppText>
              </View>
              <Stepper value={draft.estimateMin} onChange={(n) => set('estimateMin', n)} min={5} max={480} step={draft.estimateMin >= 60 ? 15 : 5} format={formatDuration} />
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: space.md }}>
              {ESTIMATE_PRESETS.map((m) => (
                <Chip key={m} label={formatDuration(m)} selected={draft.estimateMin === m} onPress={() => set('estimateMin', m)} />
              ))}
            </ScrollView>
          </GlassCard>

          <DateTimeField
            label="Start at"
            icon="time-outline"
            mode="date"
            placeholder={draft.keepAutoSlot ? 'Planned automatically' : 'Let the planner decide'}
            value={draft.startAt}
            onChange={(d) => setDraft((x) => ({ ...x, startAt: d ? withTimeOf(d, x.startAt ?? defaultStart()) : null, keepAutoSlot: d ? false : x.keepAutoSlot }))}
            format={fmtDateTime}
          />
          {draft.startAt ? (
            <DateTimeField label="Start time" icon="time-outline" mode="time" value={draft.startAt} onChange={(d) => d && set('startAt', d)} format={formatTime} clearable={false} />
          ) : null}
          {draft.startAt ? (
            <AppText variant="caption" color="tertiary" style={{ marginBottom: space.sm }}>
              Pinned: the Smart Planner will keep this exact time.
            </AppText>
          ) : null}
          {clash.length > 0 ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: space.sm }}>
              <Ionicons name="warning" size={16} color={c.warning} style={{ marginRight: 8 }} />
              <AppText variant="caption" color="warning" style={{ flex: 1 }}>
                Overlaps with “{clash[0].title}”{clash.length > 1 ? ` and ${clash.length - 1} more` : ''}.
              </AppText>
            </View>
          ) : null}

          <SectionHeader title="Reminder" />
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            {REMINDER_OPTIONS.map((o) => (
              <Chip key={String(o.value)} label={o.label} selected={draft.reminderMin === o.value} onPress={() => set('reminderMin', o.value)} />
            ))}
          </ScrollView>
          {errors.reminder ? <AppText variant="caption" color="danger" style={{ marginTop: 6 }}>{errors.reminder}</AppText> : null}

          <SectionHeader title="Repeat" />
          <View style={{ flexDirection: 'row' }}>
            <Chip label="Never" selected={!draft.repeat} onPress={() => setRepeatFreq(null)} />
            <Chip label="Daily" selected={draft.repeat?.freq === 'daily'} onPress={() => setRepeatFreq('daily')} />
            <Chip label="Weekly" selected={draft.repeat?.freq === 'weekly'} onPress={() => setRepeatFreq('weekly')} />
            <Chip label="Monthly" selected={draft.repeat?.freq === 'monthly'} onPress={() => setRepeatFreq('monthly')} />
          </View>
          {draft.repeat ? (
            <GlassCard padding={space.md} style={{ marginTop: space.md }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <AppText color="secondary">Every</AppText>
                <Stepper
                  value={draft.repeat.interval}
                  onChange={(n) => set('repeat', { ...draft.repeat!, interval: n })}
                  min={1}
                  max={30}
                  step={1}
                  format={(n) => `${n} ${{ daily: 'day', weekly: 'week', monthly: 'month' }[draft.repeat!.freq]}${n === 1 ? '' : 's'}`}
                />
              </View>
              {draft.repeat.freq === 'weekly' ? (
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: space.md }}>
                  {WEEKDAYS.map((w) => {
                    const on = draft.repeat!.weekdays.includes(w.d);
                    return (
                      <Pressable
                        key={w.d}
                        accessibilityRole="button"
                        accessibilityState={{ selected: on }}
                        accessibilityLabel={['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][w.d]}
                        onPress={() => {
                          tap('select');
                          toggleWeekday(w.d);
                        }}
                        style={{ width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? c.accent : c.surface, borderWidth: 1, borderColor: on ? c.accent : c.border }}
                      >
                        <AppText variant="caption" style={{ color: on ? '#fff' : c.textSecondary }}>{w.l}</AppText>
                      </Pressable>
                    );
                  })}
                </View>
              ) : null}
              <View style={{ marginTop: space.md }}>
                <DateTimeField
                  label="Ends on"
                  mode="date"
                  value={draft.repeat.until}
                  placeholder="Never"
                  onChange={(d) => set('repeat', { ...draft.repeat!, until: d ? endOfDayOf(d) : null })}
                  format={(d) => `${formatShortDate(d)}`}
                />
              </View>
              <AppText variant="caption" color="tertiary">{repeatPreview}. A new copy appears when you complete this one.</AppText>
              {errors.repeat ? <AppText variant="caption" color="danger" style={{ marginTop: 4 }}>{errors.repeat}</AppText> : null}
            </GlassCard>
          ) : null}

          <SectionHeader title={`Subtasks${draft.subtasks.length ? ` (${draft.subtasks.filter((s) => s.done).length}/${draft.subtasks.length})` : ''}`} />
          {draft.subtasks.map((s) => (
            <View key={s.id} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 6 }}>
              <Checkbox checked={s.done} label={`Subtask ${s.title}`} onToggle={() => set('subtasks', draft.subtasks.map((x) => (x.id === s.id ? { ...x, done: !x.done } : x)))} />
              <TextInput
                value={s.title}
                onChangeText={(v) => set('subtasks', draft.subtasks.map((x) => (x.id === s.id ? { ...x, title: v } : x)))}
                accessibilityLabel="Subtask title"
                style={{ flex: 1, marginHorizontal: 12, color: s.done ? c.textTertiary : c.text, fontFamily: 'Inter_400Regular', fontSize: 15, textDecorationLine: s.done ? 'line-through' : 'none' }}
                placeholderTextColor={c.textTertiary}
              />
              <Pressable hitSlop={10} accessibilityRole="button" accessibilityLabel="Remove subtask" onPress={() => set('subtasks', draft.subtasks.filter((x) => x.id !== s.id))}>
                <Ionicons name="close-circle" size={20} color={c.textTertiary} />
              </Pressable>
            </View>
          ))}
          <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 6 }}>
            <View style={{ flex: 1 }}>
              <TextField ref={subRef} placeholder="Add a subtask" value={newSub} onChangeText={setNewSub} onSubmitEditing={addSubtask} returnKeyType="done" blurOnSubmit={false} />
            </View>
            <View style={{ marginLeft: 10, marginBottom: space.md }}>
              <IconButton icon="add" label="Add subtask" onPress={addSubtask} filled />
            </View>
          </View>

          {existing ? (
            <View style={{ marginTop: space.xl, gap: 10 }}>
              <Button
                title="Duplicate task"
                kind="secondary"
                icon="copy-outline"
                onPress={() => {
                  const copy = store().duplicateTask(existing.id);
                  router.back();
                  if (copy) toast.show('Task duplicated');
                }}
              />
              <Button title="Delete task" kind="danger" icon="trash-outline" onPress={remove} />
            </View>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

/** Take the calendar day from `day`, but keep the time of day from `from` (or 09:00 when unset). */
function withTimeOf(day: Date, from: Date | null): Date {
  const out = new Date(day);
  if (from) out.setHours(from.getHours(), from.getMinutes(), 0, 0);
  else out.setHours(17, 0, 0, 0);
  return out;
}

function defaultStart(): Date {
  const d = new Date();
  d.setMinutes(Math.ceil(d.getMinutes() / 15) * 15, 0, 0);
  return d;
}

function endOfDayOf(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 0);
}

