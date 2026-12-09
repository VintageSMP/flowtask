export type Priority = 'low' | 'medium' | 'high' | 'urgent';

export type RecurrenceFreq = 'daily' | 'weekly' | 'monthly';

export interface Recurrence {
  freq: RecurrenceFreq;
  /** Repeat every N days / weeks / months. Always >= 1. */
  interval: number;
  /** Weekly only: 0 = Sunday ... 6 = Saturday. Empty/undefined = same weekday as the source date. */
  weekdays?: number[];
  /** Inclusive end date (ISO). No further occurrences are created after it. */
  until?: string | null;
}

export interface Subtask {
  id: string;
  title: string;
  done: boolean;
}

/** Fields shared by everything that syncs with the backend. */
export interface Syncable {
  id: string;
  createdAt: string;
  /** Client-side last-write timestamp, used for last-write-wins merging. */
  updatedAt: string;
  /** Tombstone. Deleted rows stay around until synced so deletes propagate. */
  deletedAt: string | null;
  /** True when there are local changes that have not reached the server yet. Never sent. */
  dirty?: boolean;
}

export interface Task extends Syncable {
  title: string;
  notes: string;
  priority: Priority;
  projectId: string | null;
  category: string | null;
  /** Deadline (ISO). */
  dueAt: string | null;
  /** Estimated duration in minutes. */
  estimateMin: number;
  /** Planned slot (ISO). Set either by the planner or manually. */
  scheduledStart: string | null;
  scheduledEnd: string | null;
  /** True when the user chose the time by hand. The planner never moves pinned tasks. */
  pinned: boolean;
  /** Minutes before the scheduled start (or the deadline when unscheduled). null = no reminder. */
  reminderMin: number | null;
  recurrence: Recurrence | null;
  subtasks: Subtask[];
  completedAt: string | null;
  /** Id of the next occurrence created when this recurring task was completed. */
  spawnedNextId: string | null;
}

export interface Project extends Syncable {
  name: string;
  color: string;
}

export type ThemeMode = 'system' | 'light' | 'dark';

export interface NotificationPrefs {
  taskReminders: boolean;
  deadlineReminders: boolean;
  /** Minutes before a deadline. */
  deadlineLeadMin: number;
  dailyPlan: boolean;
  /** Minutes after midnight, local time. */
  dailyPlanTimeMin: number;
}

export interface Settings {
  displayName: string;
  themeMode: ThemeMode;
  accentId: string;
  /** Minutes after midnight, local time. */
  workStartMin: number;
  workEndMin: number;
  /** 0 = Sunday ... 6 = Saturday. */
  workDays: number[];
  /** Gap kept between auto-planned tasks (advanced planning). */
  bufferMin: number;
  /** First day of the week: 0 = Sunday, 1 = Monday. */
  weekStart: 0 | 1;
  notifications: NotificationPrefs;
  updatedAt: string;
}

export const PRIORITIES: Priority[] = ['low', 'medium', 'high', 'urgent'];
