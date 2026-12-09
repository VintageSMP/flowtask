import type { RemoteAPI } from '@/features/sync/engine';
import type { ProjectRow, SettingsRow, TaskRow } from '@/features/sync/mapping';
import type { Cursor } from '@/store/taskStore';
import type { Settings } from '@/types';

type AnyRow = (TaskRow | ProjectRow) & { server_updated_at?: string };

/**
 * In-memory stand-in for the Supabase backend. It mimics the behaviours the engine relies on:
 *  - server_updated_at assigned by the server (same value for a whole upsert batch, like now())
 *  - Postgres-style timestamps ("+00:00", microseconds)
 *  - keyset ordering/pagination on (server_updated_at, id)
 *  - row ownership (RLS): you cannot overwrite another user's row
 */
export class FakeRemote implements RemoteAPI {
  tables: { projects: Map<string, AnyRow>; tasks: Map<string, AnyRow> } = { projects: new Map(), tasks: new Map() };
  settings = new Map<string, SettingsRow>();
  clock = Date.UTC(2026, 0, 1);
  /** Hold the clock still to produce many rows with an identical server timestamp. */
  freezeClock = false;
  failNext: Error | null = null;
  calls = { fetchTasks: 0, upsertTasks: 0 };
  beforeUpsertTasks: (() => void) | null = null;

  constructor(public userId: string) {}

  private stamp(): string {
    if (!this.freezeClock) this.clock += 1000;
    return new Date(this.clock).toISOString().replace('Z', '123+00:00');
  }

  private maybeFail() {
    if (this.failNext) {
      const e = this.failNext;
      this.failNext = null;
      throw e;
    }
  }

  private fetch(table: 'projects' | 'tasks', cursor: Cursor | null, limit: number): AnyRow[] {
    this.maybeFail();
    return [...this.tables[table].values()]
      .filter((r) => r.user_id === this.userId)
      .filter((r) => {
        if (!cursor) return true;
        const at = r.server_updated_at as string;
        return at > cursor.at || (at === cursor.at && r.id > cursor.id);
      })
      .sort((a, b) => ((a.server_updated_at as string) === (b.server_updated_at as string) ? (a.id < b.id ? -1 : 1) : (a.server_updated_at as string) < (b.server_updated_at as string) ? -1 : 1))
      .slice(0, limit);
  }

  private put(table: 'projects' | 'tasks', rows: AnyRow[]) {
    this.maybeFail();
    const at = this.stamp();
    for (const r of rows) {
      const existing = this.tables[table].get(r.id);
      if (existing && existing.user_id !== r.user_id) throw new Error('new row violates row-level security policy');
      if (r.user_id !== this.userId) throw new Error('new row violates row-level security policy');
      this.tables[table].set(r.id, { ...r, server_updated_at: at });
    }
  }

  async fetchProjects(cursor: Cursor | null, limit: number) {
    return this.fetch('projects', cursor, limit) as ProjectRow[];
  }
  async fetchTasks(cursor: Cursor | null, limit: number) {
    this.calls.fetchTasks++;
    return this.fetch('tasks', cursor, limit) as TaskRow[];
  }
  async upsertProjects(rows: ProjectRow[]) {
    this.put('projects', rows);
  }
  async upsertTasks(rows: TaskRow[]) {
    this.calls.upsertTasks++;
    this.beforeUpsertTasks?.();
    this.put('tasks', rows);
  }
  async fetchSettings() {
    this.maybeFail();
    return this.settings.get(this.userId) ?? null;
  }
  async upsertSettings(userId: string, settings: Settings) {
    this.maybeFail();
    this.settings.set(userId, { user_id: userId, settings, updated_at: new Date(this.clock).toISOString() });
  }

  /** Simulates another device editing a task on the server. */
  serverEdit(id: string, patch: Partial<TaskRow>) {
    const cur = this.tables.tasks.get(id) as TaskRow;
    this.put('tasks', [{ ...cur, ...patch }]);
  }
}
