import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { Alert, Pressable, View } from 'react-native';

import { TextField } from '@/components/forms';
import { AppText, Button, EmptyState, GlassCard, IconButton, ProBadge, Screen, Sheet, toast } from '@/components/ui';
import { FREE_LIMITS, projectLimitReached } from '@/features/billing/entitlements';
import { useEntitlement, useProjects, useTasks } from '@/hooks/useData';
import { useTaskStore } from '@/store/taskStore';
import { space, useTheme } from '@/theme';

export const PROJECT_COLORS = ['#8B5CF6', '#EC4899', '#F97316', '#EAB308', '#22C55E', '#14B8A6', '#38BDF8', '#6366F1'];

export default function ProjectsScreen() {
  const { c } = useTheme();
  const projects = useProjects();
  const tasks = useTasks();
  const entitlement = useEntitlement();
  const [editing, setEditing] = useState<{ id: string | null; name: string; color: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const t of tasks) if (t.projectId && !t.completedAt) m.set(t.projectId, (m.get(t.projectId) ?? 0) + 1);
    return m;
  }, [tasks]);

  const limitReached = projectLimitReached(projects.length, entitlement);

  const startNew = () => {
    if (limitReached) {
      router.push('/paywall');
      return;
    }
    setError(null);
    setEditing({ id: null, name: '', color: PROJECT_COLORS[projects.length % PROJECT_COLORS.length] });
  };

  const save = () => {
    if (!editing) return;
    const name = editing.name.replace(/\s+/g, ' ').trim();
    if (!name) return setError('Give the project a name.');
    if (name.length > 80) return setError('Keep the name under 80 characters.');
    if (projects.some((p) => p.id !== editing.id && p.name.toLowerCase() === name.toLowerCase())) return setError('You already have a project with that name.');
    const store = useTaskStore.getState();
    if (editing.id) store.updateProject(editing.id, { name, color: editing.color });
    else {
      // Re-check at save time: the limit must hold even if the sheet was opened earlier.
      if (projectLimitReached(projects.length, entitlement)) return router.push('/paywall');
      store.addProject({ name, color: editing.color });
    }
    setEditing(null);
  };

  const remove = (id: string, name: string) => {
    const n = counts.get(id) ?? 0;
    Alert.alert(`Delete “${name}”?`, n > 0 ? `Its ${n} open ${n === 1 ? 'task' : 'tasks'} will be kept and moved to “No project”.` : 'This cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          useTaskStore.getState().deleteProject(id);
          setEditing(null);
          toast.show('Project deleted');
        },
      },
    ]);
  };

  return (
    <Screen>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <IconButton icon="chevron-back" label="Back" filled onPress={() => router.back()} />
        <AppText variant="heading">Projects</AppText>
        <IconButton icon="add" label="New project" filled onPress={startNew} />
      </View>

      {!entitlement.isPro ? (
        <Pressable accessibilityRole="button" onPress={() => router.push('/paywall')} style={{ flexDirection: 'row', alignItems: 'center', marginTop: space.lg }}>
          <AppText variant="caption" color="secondary" style={{ flex: 1 }}>
            {projects.length} of {FREE_LIMITS.maxProjects} free projects used
          </AppText>
          {limitReached ? <ProBadge /> : null}
        </Pressable>
      ) : null}

      <View style={{ marginTop: space.lg }}>
        {projects.length === 0 ? (
          <EmptyState icon="folder-open-outline" title="No projects yet" message="Group related tasks into projects, like “Website” or “Home”." action={<Button title="Create a project" icon="add" onPress={startNew} />} />
        ) : (
          projects.map((p) => (
            <GlassCard
              key={p.id}
              onPress={() => {
                setError(null);
                setEditing({ id: p.id, name: p.name, color: p.color });
              }}
              style={{ marginBottom: 10 }}
              padding={space.lg}
              accessibilityLabel={`${p.name}, ${counts.get(p.id) ?? 0} open tasks. Edit`}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <View style={{ width: 14, height: 14, borderRadius: 7, backgroundColor: p.color, marginRight: 12 }} />
                <AppText variant="bodyStrong" style={{ flex: 1 }} numberOfLines={1}>{p.name}</AppText>
                <AppText variant="caption" color="tertiary">{counts.get(p.id) ?? 0} open</AppText>
                <Ionicons name="chevron-forward" size={16} color={c.textTertiary} style={{ marginLeft: 8 }} />
              </View>
            </GlassCard>
          ))
        )}
      </View>

      <Sheet visible={!!editing} onClose={() => setEditing(null)} title={editing?.id ? 'Edit project' : 'New project'}>
        {editing ? (
          <>
            <TextField label="Name" value={editing.name} onChangeText={(v) => { setEditing({ ...editing, name: v }); setError(null); }} error={error} autoFocus maxLength={80} placeholder="Project name" returnKeyType="done" onSubmitEditing={save} />
            <AppText variant="label" color="tertiary" style={{ marginBottom: 8, textTransform: 'uppercase' }}>Colour</AppText>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginBottom: space.lg }}>
              {PROJECT_COLORS.map((col) => (
                <Pressable
                  key={col}
                  accessibilityRole="button"
                  accessibilityState={{ selected: editing.color === col }}
                  accessibilityLabel={`Colour ${col}`}
                  onPress={() => setEditing({ ...editing, color: col })}
                  style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: col, alignItems: 'center', justifyContent: 'center', borderWidth: editing.color === col ? 3 : 0, borderColor: c.text }}
                >
                  {editing.color === col ? <Ionicons name="checkmark" size={18} color="#fff" /> : null}
                </Pressable>
              ))}
            </View>
            <Button title={editing.id ? 'Save changes' : 'Create project'} onPress={save} />
            {editing.id ? <Button title="Delete project" kind="danger" onPress={() => remove(editing.id as string, editing.name)} style={{ marginTop: 10 }} /> : null}
          </>
        ) : null}
      </Sheet>
    </Screen>
  );
}
