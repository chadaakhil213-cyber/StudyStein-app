-- Quiz sessions contain answer keys and must only be read by the trusted server service role.
drop policy if exists "student_quiz_sessions_owner_all" on public.student_quiz_sessions;
