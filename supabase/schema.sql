-- FlowTask backend schema. Run once in the Supabase SQL editor (or `supabase db push`).
-- Safe to re-run: every statement is idempotent.
--
-- Security model: the app only ever holds the PUBLIC anon key. Everything below is
-- protected by Row Level Security: a signed-in user can read and write ONLY rows whose
-- user_id equals their own auth.uid(). Never put the service_role key in the app.

-- ---------------------------------------------------------------- projects
create table if not exists public.projects (
  id                uuid primary key,
  user_id           uuid not null references auth.users(id) on delete cascade default auth.uid(),
  name              text not null check (char_length(name) between 1 and 80),
  color             text not null default '#8B5CF6' check (color ~ '^#[0-9A-Fa-f]{6}$'),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),   -- client clock, used for last-write-wins
  deleted_at        timestamptz,                          -- tombstone so deletes sync
  server_updated_at timestamptz not null default now()    -- server clock, used as the pull cursor
);

-- ------------------------------------------------------------------- tasks
create table if not exists public.tasks (
  id                uuid primary key,
  user_id           uuid not null references auth.users(id) on delete cascade default auth.uid(),
  title             text not null check (char_length(title) between 1 and 300),
  notes             text not null default '' check (char_length(notes) <= 5000),
  priority          text not null default 'medium' check (priority in ('low','medium','high','urgent')),
  project_id        uuid references public.projects(id) on delete set null,
  category          text check (category is null or char_length(category) <= 60),
  due_at            timestamptz,
  estimate_min      integer not null default 30 check (estimate_min between 5 and 1440),
  scheduled_start   timestamptz,
  scheduled_end     timestamptz,
  pinned            boolean not null default false,
  reminder_min      integer check (reminder_min is null or reminder_min >= 0),
  recurrence        jsonb,
  subtasks          jsonb not null default '[]'::jsonb,
  completed_at      timestamptz,
  spawned_next_id   uuid,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  deleted_at        timestamptz,
  server_updated_at timestamptz not null default now()
);

-- ----------------------------------------------------------- user settings
create table if not exists public.user_settings (
  user_id    uuid primary key references auth.users(id) on delete cascade default auth.uid(),
  settings   jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- ----------------------------------------------------------------- indexes
-- Keyset pagination for incremental sync: order by (server_updated_at, id) after a cursor.
create index if not exists projects_user_cursor_idx on public.projects (user_id, server_updated_at, id);
create index if not exists tasks_user_cursor_idx    on public.tasks    (user_id, server_updated_at, id);

-- ------------------------------------------------------------ server clock
-- The pull cursor must come from ONE trusted clock. Device clocks can be wrong, so
-- server_updated_at is always overwritten here, whatever the client sends.
create or replace function public.set_server_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.server_updated_at := clock_timestamp();
  return new;
end;
$$;

drop trigger if exists projects_server_updated_at on public.projects;
create trigger projects_server_updated_at
  before insert or update on public.projects
  for each row execute function public.set_server_updated_at();

drop trigger if exists tasks_server_updated_at on public.tasks;
create trigger tasks_server_updated_at
  before insert or update on public.tasks
  for each row execute function public.set_server_updated_at();

-- ------------------------------------------------- last-write-wins on push
-- A stale device that reconnects must not overwrite a newer edit made elsewhere.
-- The upsert still "succeeds"; the older row is simply ignored (the app then pulls the newer one).
create or replace function public.ignore_stale_update()
returns trigger
language plpgsql
as $$
begin
  if new.updated_at < old.updated_at then
    return old;
  end if;
  return new;
end;
$$;

drop trigger if exists projects_ignore_stale on public.projects;
create trigger projects_ignore_stale
  before update on public.projects
  for each row execute function public.ignore_stale_update();

drop trigger if exists tasks_ignore_stale on public.tasks;
create trigger tasks_ignore_stale
  before update on public.tasks
  for each row execute function public.ignore_stale_update();

-- --------------------------------------------------- row level security
alter table public.projects      enable row level security;
alter table public.tasks         enable row level security;
alter table public.user_settings enable row level security;

drop policy if exists "projects: owner full access" on public.projects;
create policy "projects: owner full access" on public.projects
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists "tasks: owner full access" on public.tasks;
create policy "tasks: owner full access" on public.tasks
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists "settings: owner full access" on public.user_settings;
create policy "settings: owner full access" on public.user_settings
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- Anonymous (signed-out) clients get nothing.
revoke all on public.projects, public.tasks, public.user_settings from anon;
grant select, insert, update, delete on public.projects, public.tasks, public.user_settings to authenticated;

-- ------------------------------------------------------ account deletion
-- Required by Apple App Review for apps with account creation. Runs with the function
-- owner's rights but can only ever delete the CALLER's own account. All of that user's rows
-- are removed through the ON DELETE CASCADE foreign keys above.
create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'not authenticated';
  end if;
  delete from auth.users where id = uid;
end;
$$;

revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
