-- StudyStein PostgreSQL + Supabase RLS Schema Migration
-- Run in Supabase SQL Editor or via Supabase CLI before production deployment.

create extension if not exists "pgcrypto";

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null default '',
  display_name text not null default '',
  role text not null default 'student' check (role in ('student', 'teacher', 'admin')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid references public.profiles(id) on delete cascade,
  workspace_type text not null default 'teacher' check (workspace_type in ('student', 'teacher')),
  title text not null default 'Untitled lesson',
  subject text not null default '',
  grade text not null default '',
  curriculum text not null default '',
  prompt text not null default '',
  lesson_json jsonb,
  smart_notes_json jsonb,
  status text not null default 'draft',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.materials (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid references public.profiles(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  original_name text not null,
  stored_name text not null,
  storage_path text not null default '',
  mime_type text not null,
  byte_size bigint not null,
  extracted_text text not null,
  extraction_method text not null,
  page_count integer not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.exports (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid references public.profiles(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  format text not null,
  file_name text not null,
  file_path text not null default '',
  storage_path text not null default '',
  status text not null,
  byte_size bigint not null default 0,
  error text not null default '',
  created_at timestamptz not null default now(),
  completed_at timestamptz
);

create table if not exists public.quiz_attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id) on delete cascade,
  project_id uuid references public.projects(id) on delete set null,
  topic text not null,
  study_mode text not null check (study_mode in ('first_time', 'revision')),
  derived_difficulty text not null,
  score integer not null,
  total integer not null,
  weak_concepts jsonb not null default '[]'::jsonb,
  grade_result jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.blurting_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id) on delete cascade,
  project_id uuid references public.projects(id) on delete set null,
  topic text not null,
  recall_text text not null,
  evaluation_json jsonb not null,
  created_at timestamptz not null default now()
);

create table if not exists public.student_quiz_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  topic text not null,
  study_mode text not null check (study_mode in ('first_time', 'revision')),
  derived_difficulty text not null check (derived_difficulty in ('foundational', 'balanced', 'challenging')),
  quiz_json jsonb not null,
  created_at timestamptz not null default now()
);

alter table public.quiz_attempts
  add column if not exists quiz_session_id uuid;

create index if not exists idx_projects_owner on public.projects(owner_id, updated_at desc);
create index if not exists idx_materials_project on public.materials(project_id);
create index if not exists idx_exports_project on public.exports(project_id, created_at desc);
create index if not exists idx_quiz_attempts_user on public.quiz_attempts(user_id, created_at desc);
create unique index if not exists idx_quiz_attempts_session on public.quiz_attempts(quiz_session_id) where quiz_session_id is not null;
create index if not exists idx_blurting_sessions_user on public.blurting_sessions(user_id, created_at desc);
create index if not exists idx_student_quiz_sessions_user on public.student_quiz_sessions(user_id, created_at desc);

-- Row Level Security
alter table public.profiles enable row level security;
alter table public.projects enable row level security;
alter table public.materials enable row level security;
alter table public.exports enable row level security;
alter table public.quiz_attempts enable row level security;
alter table public.blurting_sessions enable row level security;
alter table public.student_quiz_sessions enable row level security;

-- Profiles: users can view and update their own display_name only (role is managed server-side)
create policy "profiles_select_own" on public.profiles
  for select using (auth.uid() = id);

create policy "profiles_update_own_safe" on public.profiles
  for update using (auth.uid() = id)
  with check (auth.uid() = id and role = (select p.role from public.profiles p where p.id = auth.uid()));

-- Projects: strict owner isolation (students cannot access other students' or teachers' private data)
create policy "projects_owner_all" on public.projects
  for all using (auth.uid() = owner_id)
  with check (auth.uid() = owner_id);

-- Materials: strict owner isolation
create policy "materials_owner_all" on public.materials
  for all using (auth.uid() = owner_id)
  with check (auth.uid() = owner_id);

-- Exports: strict owner isolation
create policy "exports_owner_all" on public.exports
  for all using (auth.uid() = owner_id)
  with check (auth.uid() = owner_id);

-- Quiz attempts & blurting sessions: strict user isolation
create policy "quiz_attempts_owner_all" on public.quiz_attempts
  for all using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "blurting_owner_all" on public.blurting_sessions
  for all using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- Quiz answer keys are server-only. The service role bypasses RLS; no client policy is granted.
drop policy if exists "student_quiz_sessions_owner_all" on public.student_quiz_sessions;

-- Private storage buckets for uploads and exports
insert into storage.buckets (id, name, public)
values ('studystein-uploads', 'studystein-uploads', false),
       ('studystein-exports', 'studystein-exports', false)
on conflict (id) do nothing;
