-- Persist the response alongside each score so retries can recover after a partial network/database failure.
alter table public.quiz_attempts
  add column if not exists grade_result jsonb;
