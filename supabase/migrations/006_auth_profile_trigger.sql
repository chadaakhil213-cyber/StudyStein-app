-- Ensure every Supabase auth user always has a corresponding public.profiles row.
-- This migration is additive and idempotent; existing profiles and roles are never modified.

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, display_name, role)
  values (
    new.id,
    coalesce(lower(trim(new.email)), ''),
    coalesce(new.raw_user_meta_data ->> 'display_name', ''),
    'student'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Safely backfill any existing auth users missing a profile row without altering existing records.
insert into public.profiles (id, email, display_name, role)
select
  u.id,
  coalesce(lower(trim(u.email)), ''),
  coalesce(u.raw_user_meta_data ->> 'display_name', ''),
  'student'
from auth.users u
where not exists (
  select 1 from public.profiles p where p.id = u.id
)
on conflict (id) do nothing;
