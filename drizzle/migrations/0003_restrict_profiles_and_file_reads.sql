create or replace function public.visible_profile_ids()
returns setof uuid
language sql stable security definer set search_path = public
as $$
  select (select auth.uid())
  union
  select case when f.requester_id = (select auth.uid()) then f.receiver_id else f.requester_id end
    from public.friendships f
    where f.requester_id = (select auth.uid()) or f.receiver_id = (select auth.uid())
  union
  select m.user_id from public.server_members m
    where m.server_id in (select s.server_id from public.server_members s where s.user_id = (select auth.uid()))
  union
  select b.blocked_id from public.user_blocks b where b.blocker_id = (select auth.uid());
$$;
revoke execute on function public.visible_profile_ids() from public, anon;
grant execute on function public.visible_profile_ids() to authenticated, service_role;

create or replace function public.find_user_id_by_username(_username text)
returns uuid
language sql stable security definer set search_path = public
as $$
  select id from public.profiles
  where (select auth.uid()) is not null
    and username = lower(btrim(_username));
$$;
revoke execute on function public.find_user_id_by_username(text) from public, anon;
grant execute on function public.find_user_id_by_username(text) to authenticated, service_role;

drop policy "profiles readable by signed in users" on public.profiles;
create policy "view own and connected profiles" on public.profiles
  for select to authenticated
  using (id = (select auth.uid()) or id in (select public.visible_profile_ids()));

drop policy "signed in users read avatar files" on storage.objects;
create policy "read own and connected avatar files" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'avatars'
    and (
      (storage.foldername(name))[1] = (select auth.uid())::text
      or (storage.foldername(name))[1] in (select public.visible_profile_ids()::text)
    )
  );

drop policy "read attachments of readable messages" on storage.objects;
create policy "read own or received attachments" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'attachments'
    and (
      (storage.foldername(name))[1] = (select auth.uid())::text
      or exists (
        select 1 from public.messages m
        where m.attachment_path = objects.name
          and (
            m.sender_id = (select auth.uid())
            or m.recipient_id = (select auth.uid())
            or m.channel_id in (
              select c.id from public.channels c
              where c.server_id in (select public.user_server_ids())
            )
          )
      )
    )
  );