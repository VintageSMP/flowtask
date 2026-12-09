import type { PlannerSettings } from '@/features/scheduler/scheduler';
import type { Task } from '@/types';

let counter = 0;

export function makeTask(overrides: Partial<Task> = {}): Task {
  counter++;
  const id = overrides.id ?? `task-${String(counter).padStart(4, '0')}`;
  return {
    id,
    title: `Task ${counter}`,
    notes: '',
    priority: 'medium',
    projectId: null,
    category: null,
    dueAt: null,
    estimateMin: 30,
    scheduledStart: null,
    scheduledEnd: null,
    pinned: false,
    reminderMin: null,
    recurrence: null,
    subtasks: [],
    completedAt: null,
    spawnedNextId: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    deletedAt: null,
    ...overrides,
  };
}

/** Local-time Date: month is 1-based to keep tests readable. */
export const at = (y: number, mo: number, d: number, h = 0, mi = 0) => new Date(y, mo - 1, d, h, mi, 0, 0);

export const WORK: PlannerSettings = {
  workStartMin: 9 * 60,
  workEndMin: 17 * 60,
  workDays: [1, 2, 3, 4, 5],
  bufferMin: 0,
};
