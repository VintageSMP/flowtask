import type { SupabaseClient } from '@supabase/supabase-js';

import type { Cursor } from '@/store/taskStore';
import type { Settings } from '@/types';

import type { RemoteAPI } from './engine';
import type { ProjectRow, SettingsRow, TaskRow } from './mapping';

/** Thin Supabase implementation of RemoteAPI. All access is scoped to the signed-in user by RLS. */
export function createSupabaseRemote(client: SupabaseClient): RemoteAPI {
  async function fetchChanges<T>(table: 'projects' | 'tasks', cursor: Cursor | null, limit: number): Promise<T[]> {
    let q = client
      .from(table)
      .select('*')
      .order('server_updated_at', { ascending: true })
      .order('id', { ascending: true })
      .limit(limit);
    if (cursor) {
      // Keyset pagination on (server_updated_at, id): rows written in the same transaction share a timestamp.
      q = q.or(`server_updated_at.gt."${cursor.at}",and(server_updated_at.eq."${cursor.at}",id.gt."${cursor.id}")`);
    }
    const { data, error } = await q;
    if (error) throw error;
    return (data ?? []) as T[];
  }

  return {
    fetchProjects: (cursor, limit) => fetchChanges<ProjectRow>('projects', cursor, limit),
    fetchTasks: (cursor, limit) => fetchChanges<TaskRow>('tasks', cursor, limit),

    async upsertProjects(rows) {
      if (rows.length === 0) return;
      const { error } = await client.from('projects').upsert(rows, { onConflict: 'id' });
      if (error) throw error;
    },
    async upsertTasks(rows) {
      if (rows.length === 0) return;
      const { error } = await client.from('tasks').upsert(rows, { onConflict: 'id' });
      if (error) throw error;
    },

    async fetchSettings() {
      const { data, error } = await client.from('user_settings').select('*').maybeSingle();
      if (error) throw error;
      return (data as SettingsRow | null) ?? null;
    },
    async upsertSettings(userId: string, settings: Settings) {
      const { error } = await client
        .from('user_settings')
        .upsert({ user_id: userId, settings, updated_at: new Date().toISOString() }, { onConflict: 'user_id' });
      if (error) throw error;
    },
  };
}
