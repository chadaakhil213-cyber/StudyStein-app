-- Private per-user object policies for StudyStein buckets.
-- Object names must use: <auth.uid()>/<uuid>-<original-name>

drop policy if exists "studystein_uploads_select_own" on storage.objects;
create policy "studystein_uploads_select_own"
  on storage.objects for select
  using (
    bucket_id = 'studystein-uploads'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "studystein_uploads_insert_own" on storage.objects;
create policy "studystein_uploads_insert_own"
  on storage.objects for insert
  with check (
    bucket_id = 'studystein-uploads'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "studystein_uploads_delete_own" on storage.objects;
create policy "studystein_uploads_delete_own"
  on storage.objects for delete
  using (
    bucket_id = 'studystein-uploads'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "studystein_exports_select_own" on storage.objects;
create policy "studystein_exports_select_own"
  on storage.objects for select
  using (
    bucket_id = 'studystein-exports'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "studystein_exports_insert_own" on storage.objects;
create policy "studystein_exports_insert_own"
  on storage.objects for insert
  with check (
    bucket_id = 'studystein-exports'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "studystein_exports_delete_own" on storage.objects;
create policy "studystein_exports_delete_own"
  on storage.objects for delete
  using (
    bucket_id = 'studystein-exports'
    and (storage.foldername(name))[1] = auth.uid()::text
  );
