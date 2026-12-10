import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import { nextOccurrence } from '@/features/recurrence/recurrence';
import { addDays, diffDays, parseISO, startOfDay } from '@/lib/dates';
import { newId } from '@/lib/id';
import { dataStorage } from '@/lib/storage';
import type { Priority, Project, Recurrence, Subtask, Task } from '@/types';

export interface NewTaskInput {
  title: string;
  notes?: string;
  priority?: Priority;
  projectId?: string | null;
  category?: string | null;
  dueAt?: string | null;
  estimateMin?: number;
  scheduledStart?: string | null;
  scheduledEnd?: string | null;
  pinned?: boolean;
  reminderMin?: number | null;
  recurrence?: Recurrence | null;
  subtasks?: Subtask[];
}

export type TaskPatch = Partial<Omit<Task, 'id' | 'createdAt' | 'dirty'>>;

export interface PlacementInput {
  taskId: string;
  start: Date;
  end: Date;
}

export interface ScheduleSnapshot {
  id: string;
  scheduledStart: string | null;
  scheduledEnd: string | null;
  pinned: boolean;
}

export function snapshotSchedules(tasks: Task[], ids: string[]): ScheduleSnapshot[] {
  const wanted = new Set(ids);
  return tasks
    .filter((t) => wanted.has(t.id))
    .map((t) => ({ id: t.id, scheduledStart: t.scheduledStart, scheduledEnd: t.scheduledEnd, pinned: t.pinned }));
}

export interface Cursor {
  at: string;
  id: string;
}

interface DataState {
  tasks: Record<string, Task>;
  projects: Record<string, Project>;
  /** Account the records belong to. null = created while signed out (guest data). */
  ownerId: string | null;
  /** Server cursors for incremental pulls. */
  cursors: { projects: Cursor | null; tasks: Cursor | null };
  hydrated: boolean;
}

interface DataActions {
  addTask: (input: NewTaskInput) => Task;
  updateTask: (id: string, patch: TaskPatch) => void;
  deleteTask: (id: string) => Task | undefined;
  restoreTask: (id: string) => void;
  toggleTask: (id: string) => void;
  toggleSubtask: (taskId: string, subtaskId: string) => void;
  duplicateTask: (id: string) => Task | undefined;
  applyPlacements: (placements: PlacementInput[]) => void;
  clearSchedule: (taskIds: string[]) => void;
  /** Put schedule fields back exactly as captured (used by "Undo" after auto-planning). */
  restoreSchedules: (snapshots: ScheduleSnapshot[]) => void;

  addProject: (input: { name: string; color: string }) => Project;
  updateProject: (id: string, patch: Partial<Pick<Project, 'name' | 'color'>>) => void;
  deleteProject: (id: string) => void;

  // Sync plumbing
  setOwner: (ownerId: string | null) => void;
  markAllDirty: () => void;
  applyRemote: (incoming: { tasks?: Task[]; projects?: Project[] }) => void;
  /** Merge records from a backup file. Never deletes anything; the newer edit wins; results are marked unsynced. */
  importRecords: (incoming: { tasks: Task[]; projects: Project[] }) => ImportCounts;
  markSynced: (snapshot: { tasks: Record<string, string>; projects: Record<string, string> }) => void;
  setCursors: (cursors: Partial<DataState['cursors']>) => void;
  purgeTombstones: (olderThanMs: number) => void;
  resetData: () => void;
}

export interface ImportCounts {
  tasksChanged: number;
  projectsChanged: number;
  tasksTotal: number;
}

export type TaskStore = DataState & DataActions;

const emptyData = (): Omit<DataState, 'hydrated'> => ({
  tasks: {},
  projects: {},
  ownerId: null,
  cursors: { projects: null, tasks: null },
});

const nowISO = () => new Date().toISOString();

/**
 * Timestamp for an edit: never earlier than, or equal to, the record's previous one.
 * Keeps `updatedAt` strictly increasing per record, so "was this edited?" checks and
 * last-write-wins merging stay correct even for edits within the same millisecond.
 */
export function nextStamp(prev?: string): string {
  const now = Date.now();
  const prevMs = prev ? new Date(prev).getTime() : 0;
  return new Date(Number.isFinite(prevMs) && prevMs >= now ? prevMs + 1 : now).toISOString();
}

export function normalizeTitle(s: string): string {
  return s.replace(/\s+/g, ' ').trim();
}

function buildTask(input: NewTaskInput): Task {
  const now = nowISO();
  return {
    id: newId(),
    title: normalizeTitle(input.title),
    notes: input.notes ?? '',
    priority: input.priority ?? 'medium',
    projectId: input.projectId ?? null,
    category: input.category ?? null,
    dueAt: input.dueAt ?? null,
    estimateMin: Math.max(5, Math.round(input.estimateMin ?? 30)),
    scheduledStart: input.scheduledStart ?? null,
    scheduledEnd: input.scheduledEnd ?? null,
    pinned: input.pinned ?? false,
    reminderMin: input.reminderMin ?? null,
    recurrence: input.recurrence ?? null,
    subtasks: input.subtasks ?? [],
    completedAt: null,
    spawnedNextId: null,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    dirty: true,
  };
}

/** Creates the next instance of a recurring task, or null when the series is over. */
export function buildNextOccurrence(task: Task, now: Date): Task | null {
  if (!task.recurrence) return null;
  const base = parseISO(task.dueAt) ?? now;
  let next = nextOccurrence(base, task.recurrence);
  // If the task was completed long after its deadline, jump ahead to the first occurrence from today on.
  let guard = 0;
  while (next && next.getTime() < startOfDay(now).getTime() && guard++ < 20000) {
    next = nextOccurrence(next, task.recurrence);
  }
  if (next && next.getTime() < startOfDay(now).getTime()) return null; // pathological rule: give up rather than loop
  if (!next) return null;

  const created = nowISO();
  let scheduledStart: string | null = null;
  let scheduledEnd: string | null = null;
  const s = parseISO(task.scheduledStart);
  const e = parseISO(task.scheduledEnd);
  if (task.pinned && s && e) {
    // Keep a manually timed task at the same wall-clock time on the new day.
    const shift = diffDays(base, next);
    scheduledStart = addDays(s, shift).toISOString();
    scheduledEnd = addDays(e, shift).toISOString();
  }
  return {
    ...task,
    id: newId(),
    dueAt: task.dueAt ? next.toISOString() : null,
    scheduledStart,
    scheduledEnd,
    pinned: Boolean(scheduledStart) && task.pinned,
    subtasks: task.subtasks.map((st) => ({ ...st, done: false })),
    completedAt: null,
    spawnedNextId: null,
    createdAt: created,
    updatedAt: created,
    deletedAt: null,
    dirty: true,
  };
}

export const useTaskStore = create<TaskStore>()(
  persist(
    (set, get) => ({
      ...emptyData(),
      hydrated: false,

      addTask: (input) => {
        const task = buildTask(input);
        set((s) => ({ tasks: { ...s.tasks, [task.id]: task } }));
        return task;
      },

      updateTask: (id, patch) =>
        set((s) => {
          const cur = s.tasks[id];
          if (!cur) return s;
          const next: Task = { ...cur, ...patch, updatedAt: nextStamp(cur.updatedAt), dirty: true };
          if (patch.title !== undefined) next.title = normalizeTitle(patch.title);
          if (patch.estimateMin !== undefined) next.estimateMin = Math.max(5, Math.round(patch.estimateMin));
          return { tasks: { ...s.tasks, [id]: next } };
        }),

      deleteTask: (id) => {
        const cur = get().tasks[id];
        if (!cur || cur.deletedAt) return undefined;
        const now = nextStamp(cur.updatedAt);
        set((s) => ({ tasks: { ...s.tasks, [id]: { ...cur, deletedAt: now, updatedAt: now, dirty: true } } }));
        return cur;
      },

      restoreTask: (id) =>
        set((s) => {
          const cur = s.tasks[id];
          if (!cur) return s;
          return { tasks: { ...s.tasks, [id]: { ...cur, deletedAt: null, updatedAt: nextStamp(cur.updatedAt), dirty: true } } };
        }),

      toggleTask: (id) => {
        const cur = get().tasks[id];
        if (!cur || cur.deletedAt) return;
        const now = new Date();
        const stamp = now.toISOString();

        if (!cur.completedAt) {
          const updates: Record<string, Task> = {};
          let spawnedNextId = cur.spawnedNextId;
          if (cur.recurrence) {
            const existing = cur.spawnedNextId ? get().tasks[cur.spawnedNextId] : undefined;
            if (existing && !existing.deletedAt) {
              spawnedNextId = existing.id; // already have the next one (complete -> undo -> complete)
            } else {
              const next = buildNextOccurrence(cur, now);
              if (next) {
                updates[next.id] = next;
                spawnedNextId = next.id;
              }
            }
          }
          updates[id] = { ...cur, completedAt: stamp, spawnedNextId, updatedAt: nextStamp(cur.updatedAt), dirty: true };
          set((s) => ({ tasks: { ...s.tasks, ...updates } }));
        } else {
          const updates: Record<string, Task> = {};
          const spawned = cur.spawnedNextId ? get().tasks[cur.spawnedNextId] : undefined;
          // Undo the auto-created next occurrence, but only if the user has not touched it.
          if (spawned && !spawned.deletedAt && !spawned.completedAt && spawned.updatedAt === spawned.createdAt) {
            updates[spawned.id] = { ...spawned, deletedAt: stamp, updatedAt: nextStamp(spawned.updatedAt), dirty: true };
          }
          updates[id] = { ...cur, completedAt: null, spawnedNextId: null, updatedAt: nextStamp(cur.updatedAt), dirty: true };
          set((s) => ({ tasks: { ...s.tasks, ...updates } }));
        }
      },

      toggleSubtask: (taskId, subtaskId) =>
        set((s) => {
          const cur = s.tasks[taskId];
          if (!cur) return s;
          const subtasks = cur.subtasks.map((st) => (st.id === subtaskId ? { ...st, done: !st.done } : st));
          return { tasks: { ...s.tasks, [taskId]: { ...cur, subtasks, updatedAt: nextStamp(cur.updatedAt), dirty: true } } };
        }),

      duplicateTask: (id) => {
        const cur = get().tasks[id];
        if (!cur || cur.deletedAt) return undefined;
        const copy = buildTask({
          title: `${cur.title} (copy)`,
          notes: cur.notes,
          priority: cur.priority,
          projectId: cur.projectId,
          category: cur.category,
          dueAt: cur.dueAt,
          estimateMin: cur.estimateMin,
          reminderMin: cur.reminderMin,
          recurrence: cur.recurrence,
          subtasks: cur.subtasks.map((st) => ({ ...st, id: newId(), done: false })),
        });
        set((s) => ({ tasks: { ...s.tasks, [copy.id]: copy } }));
        return copy;
      },

      applyPlacements: (placements) =>
        set((s) => {
          const tasks = { ...s.tasks };
          for (const p of placements) {
            const cur = tasks[p.taskId];
            if (!cur || cur.deletedAt || cur.completedAt || cur.pinned) continue;
            tasks[p.taskId] = {
              ...cur,
              scheduledStart: p.start.toISOString(),
              scheduledEnd: p.end.toISOString(),
              updatedAt: nextStamp(cur.updatedAt),
              dirty: true,
            };
          }
          return { tasks };
        }),

      clearSchedule: (taskIds) =>
        set((s) => {
          const tasks = { ...s.tasks };
          for (const id of taskIds) {
            const cur = tasks[id];
            if (!cur) continue;
            tasks[id] = { ...cur, scheduledStart: null, scheduledEnd: null, pinned: false, updatedAt: nextStamp(cur.updatedAt), dirty: true };
          }
          return { tasks };
        }),

      restoreSchedules: (snapshots) =>
        set((s) => {
          const tasks = { ...s.tasks };
          for (const snap of snapshots) {
            const cur = tasks[snap.id];
            if (!cur) continue;
            tasks[snap.id] = { ...cur, scheduledStart: snap.scheduledStart, scheduledEnd: snap.scheduledEnd, pinned: snap.pinned, updatedAt: nextStamp(cur.updatedAt), dirty: true };
          }
          return { tasks };
        }),

      addProject: ({ name, color }) => {
        const now = nowISO();
        const project: Project = {
          id: newId(),
          name: normalizeTitle(name),
          color,
          createdAt: now,
          updatedAt: now,
          deletedAt: null,
          dirty: true,
        };
        set((s) => ({ projects: { ...s.projects, [project.id]: project } }));
        return project;
      },

      updateProject: (id, patch) =>
        set((s) => {
          const cur = s.projects[id];
          if (!cur) return s;
          const next = { ...cur, ...patch, updatedAt: nextStamp(cur.updatedAt), dirty: true };
          if (patch.name !== undefined) next.name = normalizeTitle(patch.name);
          return { projects: { ...s.projects, [id]: next } };
        }),

      deleteProject: (id) =>
        set((s) => {
          const cur = s.projects[id];
          if (!cur) return s;
          const stamp = nowISO();
          const tasks = { ...s.tasks };
          // Tasks are kept; they just lose their project.
          for (const t of Object.values(tasks)) {
            if (t.projectId === id) tasks[t.id] = { ...t, projectId: null, updatedAt: nextStamp(t.updatedAt), dirty: true };
          }
          return {
            tasks,
            projects: { ...s.projects, [id]: { ...cur, deletedAt: stamp, updatedAt: nextStamp(cur.updatedAt), dirty: true } },
          };
        }),

      setOwner: (ownerId) => set({ ownerId }),

      markAllDirty: () =>
        set((s) => ({
          tasks: Object.fromEntries(Object.entries(s.tasks).map(([k, t]) => [k, { ...t, dirty: true }])),
          projects: Object.fromEntries(Object.entries(s.projects).map(([k, p]) => [k, { ...p, dirty: true }])),
        })),

      applyRemote: ({ tasks = [], projects = [] }) =>
        set((s) => {
          const nextTasks = { ...s.tasks };
          const nextProjects = { ...s.projects };
          // Last write wins, decided by the client-side updatedAt. Equal timestamps keep local state.
          for (const r of tasks) {
            const l = nextTasks[r.id];
            if (!l || r.updatedAt > l.updatedAt) nextTasks[r.id] = { ...r, dirty: false };
          }
          for (const r of projects) {
            const l = nextProjects[r.id];
            if (!l || r.updatedAt > l.updatedAt) nextProjects[r.id] = { ...r, dirty: false };
          }
          return { tasks: nextTasks, projects: nextProjects };
        }),

      importRecords: ({ tasks = [], projects = [] }) => {
        let tasksChanged = 0;
        let projectsChanged = 0;
        set((s) => {
          const nextTasks = { ...s.tasks };
          const nextProjects = { ...s.projects };
          // Equal timestamps keep the local copy, so restoring the same backup twice changes nothing.
          for (const r of tasks) {
            const l = nextTasks[r.id];
            if (!l || r.updatedAt > l.updatedAt) {
              nextTasks[r.id] = { ...r, dirty: true };
              tasksChanged++;
            }
          }
          for (const r of projects) {
            const l = nextProjects[r.id];
            if (!l || r.updatedAt > l.updatedAt) {
              nextProjects[r.id] = { ...r, dirty: true };
              projectsChanged++;
            }
          }
          return { tasks: nextTasks, projects: nextProjects };
        });
        return { tasksChanged, projectsChanged, tasksTotal: tasks.length };
      },

      // Only clears the dirty flag if the record was not edited again while the upload was in flight.
      markSynced: (snapshot) =>
        set((s) => {
          const tasks = { ...s.tasks };
          const projects = { ...s.projects };
          for (const [id, updatedAt] of Object.entries(snapshot.tasks)) {
            const t = tasks[id];
            if (t && t.updatedAt === updatedAt) tasks[id] = { ...t, dirty: false };
          }
          for (const [id, updatedAt] of Object.entries(snapshot.projects)) {
            const p = projects[id];
            if (p && p.updatedAt === updatedAt) projects[id] = { ...p, dirty: false };
          }
          return { tasks, projects };
        }),

      setCursors: (cursors) => set((s) => ({ cursors: { ...s.cursors, ...cursors } })),

      purgeTombstones: (olderThanMs) =>
        set((s) => {
          const cutoff = Date.now() - olderThanMs;
          const keep = <T extends { deletedAt: string | null; dirty?: boolean }>(m: Record<string, T>) =>
            Object.fromEntries(
              Object.entries(m).filter(([, v]) => !(v.deletedAt && !v.dirty && new Date(v.deletedAt).getTime() < cutoff)),
            ) as Record<string, T>;
          return { tasks: keep(s.tasks), projects: keep(s.projects) };
        }),

      resetData: () => set({ ...emptyData() }),
    }),
    {
      name: 'flowtask.data.v1',
      version: 1,
      storage: createJSONStorage(() => dataStorage),
      partialize: (s) => ({ tasks: s.tasks, projects: s.projects, ownerId: s.ownerId, cursors: s.cursors }),
      onRehydrateStorage: () => () => {
        useTaskStore.setState({ hydrated: true });
      },
    },
  ),
);

// ---------- selectors ----------

export const selectLiveTasks = (s: TaskStore): Task[] => Object.values(s.tasks).filter((t) => !t.deletedAt);
export const selectLiveProjects = (s: TaskStore): Project[] =>
  Object.values(s.projects)
    .filter((p) => !p.deletedAt)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
export const selectDirtyCount = (s: TaskStore): number =>
  Object.values(s.tasks).filter((t) => t.dirty).length + Object.values(s.projects).filter((p) => p.dirty).length;
