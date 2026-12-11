import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import React, { useCallback, useMemo, useState } from 'react';
import { Pressable, ScrollView, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { FadeIn } from 'react-native-reanimated';

import { TaskRow } from '@/components/TaskRow';
import { AppText, Button, Chip, EmptyState, IconButton, Screen, tap, toast } from '@/components/ui';
import { FILTER_LABEL, filterCounts, queryTasks, type TaskFilter } from '@/features/tasks/filter';
import { useNow, useProjectMap, useProjects, useTasks } from '@/hooks/useData';
import { useTaskStore } from '@/store/taskStore';
import { useTimerInset } from '@/hooks/useTimer';
import { TAB_INSET, radius, space, useTheme } from '@/theme';

const FILTERS: TaskFilter[] = ['open', 'today', 'upcoming', 'overdue', 'done'];

export default function TasksScreen() {
  const timerInset = useTimerInset();
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const tasks = useTasks();
  const projects = useProjects();
  const projectMap = useProjectMap();
  const now = useNow();
  const [filter, setFilter] = useState<TaskFilter>('open');
  const [search, setSearch] = useState('');
  const [projectId, setProjectId] = useState<string | null | undefined>(undefined);

  const counts = useMemo(() => filterCounts(tasks, now), [tasks, now]);
  const list = useMemo(() => queryTasks(tasks, { filter, search, projectId }, now), [tasks, filter, search, projectId, now]);

  const onToggle = useCallback((id: string) => useTaskStore.getState().toggleTask(id), []);
  const onOpen = useCallback((id: string) => router.push({ pathname: '/task/[id]', params: { id } }), []);
  const onDelete = useCallback((id: string) => {
    const removed = useTaskStore.getState().deleteTask(id);
    if (removed) toast.show('Task deleted', { actionLabel: 'Undo', onAction: () => useTaskStore.getState().restoreTask(removed.id) });
  }, []);

  const filtering = search.trim() !== '' || projectId !== undefined || filter !== 'open';

  return (
    <View style={{ flex: 1 }}>
      <Screen bottomInset={TAB_INSET + timerInset} keyboardShouldPersistTaps="handled">
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <AppText variant="display">Tasks</AppText>
          <IconButton icon="folder-open-outline" label="Projects" filled onPress={() => router.push('/projects')} />
        </View>

        <View style={{ flexDirection: 'row', alignItems: 'center', height: 46, borderRadius: radius.md, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface, paddingHorizontal: 12, marginTop: space.lg }}>
          <Ionicons name="search" size={18} color={c.textTertiary} />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Search tasks"
            placeholderTextColor={c.textTertiary}
            accessibilityLabel="Search tasks"
            returnKeyType="search"
            autoCorrect={false}
            style={{ flex: 1, marginLeft: 10, color: c.text, fontFamily: 'Inter_400Regular', fontSize: 15 }}
          />
          {search ? (
            <Pressable hitSlop={10} accessibilityRole="button" accessibilityLabel="Clear search" onPress={() => setSearch('')}>
              <Ionicons name="close-circle" size={18} color={c.textTertiary} />
            </Pressable>
          ) : null}
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: space.md, flexGrow: 0 }} keyboardShouldPersistTaps="handled">
          {FILTERS.map((f) => (
            <Chip key={f} label={`${FILTER_LABEL[f]} ${counts[f]}`} selected={filter === f} onPress={() => setFilter(f)} color={f === 'overdue' && counts.overdue > 0 ? c.danger : undefined} />
          ))}
        </ScrollView>
        {projects.length > 0 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 2, flexGrow: 0 }} keyboardShouldPersistTaps="handled">
            <Chip label="All projects" selected={projectId === undefined} onPress={() => setProjectId(undefined)} />
            <Chip label="No project" selected={projectId === null} onPress={() => setProjectId(null)} />
            {projects.map((p) => (
              <Chip key={p.id} label={p.name} color={p.color} selected={projectId === p.id} onPress={() => setProjectId(p.id)} />
            ))}
          </ScrollView>
        ) : null}

        <View style={{ marginTop: space.lg }}>
          {list.length === 0 ? (
            <EmptyState
              icon={filtering ? 'search-outline' : 'checkmark-done-outline'}
              title={filtering ? 'Nothing matches' : 'A clear slate'}
              message={filtering ? 'Try a different filter or search.' : 'Add your first task and let the planner organise your day.'}
              action={
                filtering ? (
                  <Button
                    title="Clear filters"
                    kind="secondary"
                    onPress={() => {
                      setFilter('open');
                      setSearch('');
                      setProjectId(undefined);
                    }}
                  />
                ) : (
                  <Button title="New task" icon="add" onPress={() => router.push({ pathname: '/task/[id]', params: { id: 'new' } })} />
                )
              }
            />
          ) : (
            <Animated.View entering={FadeIn.duration(250)}>
              {list.map((t) => (
                <TaskRow key={t.id} task={t} project={t.projectId ? projectMap.get(t.projectId) : undefined} now={now} onToggle={onToggle} onOpen={onOpen} onDelete={onDelete} hideProject={projectId !== undefined && projectId !== null} />
              ))}
            </Animated.View>
          )}
        </View>
      </Screen>
      <AddFab bottom={insets.bottom + 92} />
    </View>
  );
}

export function AddFab({ bottom, params }: { bottom: number; params?: { due?: string; start?: string } }) {
  const { c } = useTheme();
  const timerInset = useTimerInset();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="New task"
      onPress={() => {
        tap('medium');
        router.push({ pathname: '/task/[id]', params: { id: 'new', ...params } });
      }}
      style={{ position: 'absolute', right: space.lg, bottom: bottom + timerInset }}
    >
      <LinearGradient colors={c.accentGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ width: 58, height: 58, borderRadius: 29, alignItems: 'center', justifyContent: 'center', shadowColor: c.accent, shadowOpacity: 0.5, shadowRadius: 16, shadowOffset: { width: 0, height: 8 }, elevation: 10 }}>
        <Ionicons name="add" size={30} color="#fff" />
      </LinearGradient>
    </Pressable>
  );
}
