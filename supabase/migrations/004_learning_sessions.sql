create table if not exists public.learning_sessions (
  user_id uuid not null references auth.users(id) on delete cascade,
  session_id uuid not null,
  memory_json jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  expires_at timestamptz not null,
  primary key (user_id, session_id)
);

create index if not exists learning_sessions_expires_at_idx
  on public.learning_sessions (expires_at);

alter table public.learning_sessions enable row level security;

create policy "Users can read their own learning sessions"
  on public.learning_sessions for select
  using (auth.uid() = user_id);

create policy "Users can create their own learning sessions"
  on public.learning_sessions for insert
  with check (auth.uid() = user_id);

create policy "Users can update their own learning sessions"
  on public.learning_sessions for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "Users can delete their own learning sessions"
  on public.learning_sessions for delete
  using (auth.uid() = user_id);
