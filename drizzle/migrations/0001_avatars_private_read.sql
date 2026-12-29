drop policy "users read own avatar files" on storage.objects;
create policy "signed in users read avatar files" on storage.objects for select to authenticated
  using (bucket_id = 'avatars');