-- Grant explicit schema and table privileges for StudyStein's server-side service_role
-- and least-privilege authenticated access matching existing RLS policies.
-- Fixes Postgres error 42501 (permission denied for table public.profiles) on projects
-- where default table grants are not automatically applied to service_role.

grant usage on schema public to service_role, authenticated;

-- Full server-side CRUD on all StudyStein tables for the trusted service_role.
grant select, insert, update, delete on table
  public.profiles,
  public.projects,
  public.materials,
  public.exports,
  public.quiz_attempts,
  public.blurting_sessions,
  public.student_quiz_sessions,
  public.learning_sessions
to service_role;

grant usage, select on all sequences in schema public to service_role;

-- Never allow unauthenticated anon clients direct table access.
revoke all on table
  public.profiles,
  public.projects,
  public.materials,
  public.exports,
  public.quiz_attempts,
  public.blurting_sessions,
  public.student_quiz_sessions,
  public.learning_sessions
from anon;

-- Keep quiz answer keys strictly server-only.
revoke all on table public.student_quiz_sessions from authenticated;

-- Least-privilege grants for authenticated users (enforced by RLS policies).
revoke insert, delete, truncate on table public.profiles from authenticated;
grant select on table public.profiles to authenticated;
grant update (display_name, updated_at) on table public.profiles to authenticated;

grant select, insert, update, delete on table
  public.projects,
  public.materials,
  public.exports,
  public.quiz_attempts,
  public.blurting_sessions,
  public.learning_sessions
to authenticated;

-- Reload PostgREST schema cache so API changes take effect immediately.
notify pgrst, 'reload schema';
