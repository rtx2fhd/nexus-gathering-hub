create table public.premium_memberships (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  premium_until timestamptz not null,
  updated_at timestamptz not null default now()
);
grant select on public.premium_memberships to authenticated;
grant all on public.premium_memberships to service_role;
alter table public.premium_memberships enable row level security;
create policy "read own premium membership" on public.premium_memberships for select to authenticated
  using (user_id = (select auth.uid()));

create or replace function public._is_premium(_user uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.premium_memberships where user_id = _user and premium_until > now());
$$;
revoke execute on function public._is_premium(uuid) from public, anon, authenticated;

create or replace function public.enforce_server_create_limit()
returns trigger language plpgsql security definer set search_path = public as $$
declare _limit int := case when public._is_premium(new.owner_id) then 10 else 3 end;
begin
  if (select count(*) from public.servers where owner_id = new.owner_id) >= _limit then
    raise exception 'server_create_limit';
  end if;
  return new;
end; $$;
revoke execute on function public.enforce_server_create_limit() from public, anon, authenticated;
create trigger servers_create_limit before insert on public.servers
  for each row execute function public.enforce_server_create_limit();

create or replace function public.enforce_server_join_limit()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.server_members where server_id = new.server_id and user_id = new.user_id) then
    return new;
  end if;
  if (select count(*) from public.server_members where user_id = new.user_id) >= 20 then
    raise exception 'server_join_limit';
  end if;
  return new;
end; $$;
revoke execute on function public.enforce_server_join_limit() from public, anon, authenticated;
create trigger server_members_join_limit before insert on public.server_members
  for each row execute function public.enforce_server_join_limit();

create or replace function public.enforce_animated_banner()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.banner_url is distinct from old.banner_url and lower(coalesce(new.banner_url, '')) like '%.gif'
     and not public._is_premium(new.id) then
    raise exception 'animated_banner_premium';
  end if;
  return new;
end; $$;
revoke execute on function public.enforce_animated_banner() from public, anon, authenticated;
create trigger profiles_animated_banner before update of banner_url on public.profiles
  for each row execute function public.enforce_animated_banner();

alter table public.messages add column attachment_seconds numeric;
alter table public.messages drop constraint if exists messages_attachment_type_check;
alter table public.messages add constraint messages_attachment_type_check
  check (attachment_type in ('image', 'audio', 'file', 'video'));

create or replace function public.enforce_clip_length()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.attachment_type = 'video' and new.sender_id is not null
     and (new.attachment_seconds is null or new.attachment_seconds > 5)
     and not public._is_premium(new.sender_id) then
    raise exception 'clip_too_long';
  end if;
  return new;
end; $$;
revoke execute on function public.enforce_clip_length() from public, anon, authenticated;
create trigger messages_clip_length before insert on public.messages
  for each row execute function public.enforce_clip_length();