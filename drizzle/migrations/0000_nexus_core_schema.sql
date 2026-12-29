-- ============ PROFILES ============
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text not null,
  display_name text not null default 'Member',
  avatar_url text,
  banner_url text,
  bio text not null default '',
  created_at timestamptz not null default now(),
  constraint profiles_username_format check (username ~ '^[a-z0-9_]{3,24}$'),
  constraint profiles_display_name_len check (char_length(display_name) between 1 and 40),
  constraint profiles_bio_len check (char_length(bio) <= 300)
);
create unique index profiles_username_key on public.profiles (username);
grant select on public.profiles to authenticated;
grant update (username, display_name, avatar_url, banner_url, bio) on public.profiles to authenticated;
grant all on public.profiles to service_role;
alter table public.profiles enable row level security;
create policy "profiles readable by signed in users" on public.profiles for select to authenticated using (true);
create policy "users update own profile" on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

create or replace function public.username_available(_username text)
returns boolean language sql stable security definer set search_path = public as $$
  select lower(_username) ~ '^[a-z0-9_]{3,24}$'
     and not exists (select 1 from public.profiles where username = lower(_username));
$$;
revoke execute on function public.username_available(text) from public;
grant execute on function public.username_available(text) to anon, authenticated, service_role;

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  _wanted text := lower(coalesce(new.raw_user_meta_data->>'username', ''));
  _base text := left(regexp_replace(lower(split_part(coalesce(new.email, 'user'), '@', 1)), '[^a-z0-9_]', '', 'g'), 18);
  _fallback text;
  _display text := left(coalesce(nullif(btrim(new.raw_user_meta_data->>'display_name'), ''), split_part(coalesce(new.email, 'Member'), '@', 1)), 40);
begin
  if _base = '' then _base := 'user'; end if;
  _fallback := _base || '_' || left(replace(new.id::text, '-', ''), 5);
  if _display = '' then _display := 'Member'; end if;
  if _wanted !~ '^[a-z0-9_]{3,24}$' or exists (select 1 from public.profiles where username = _wanted) then
    _wanted := _fallback;
  end if;
  begin
    insert into public.profiles (id, username, display_name) values (new.id, _wanted, _display)
    on conflict (id) do nothing;
  exception when unique_violation then
    insert into public.profiles (id, username, display_name) values (new.id, _fallback, _display)
    on conflict (id) do nothing;
  end;
  return new;
end; $$;
revoke execute on function public.handle_new_user() from public, anon, authenticated;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ============ BLOCKS ============
create table public.user_blocks (
  blocker_id uuid not null references public.profiles(id) on delete cascade,
  blocked_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
create index user_blocks_blocked_idx on public.user_blocks (blocked_id);
grant select, insert, delete on public.user_blocks to authenticated;
grant all on public.user_blocks to service_role;
alter table public.user_blocks enable row level security;
create policy "blocker reads own blocks" on public.user_blocks for select to authenticated using (blocker_id = (select auth.uid()));
create policy "blocker creates blocks" on public.user_blocks for insert to authenticated with check (blocker_id = (select auth.uid()));
create policy "blocker removes blocks" on public.user_blocks for delete to authenticated using (blocker_id = (select auth.uid()));

create or replace function public.is_blocked_between(_a uuid, _b uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select (select auth.uid()) in (_a, _b) and exists (
    select 1 from public.user_blocks
    where (blocker_id = _a and blocked_id = _b) or (blocker_id = _b and blocked_id = _a));
$$;
revoke execute on function public.is_blocked_between(uuid, uuid) from public, anon;
grant execute on function public.is_blocked_between(uuid, uuid) to authenticated, service_role;

-- ============ FRIENDSHIPS ============
create table public.friendships (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null references public.profiles(id) on delete cascade,
  receiver_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted')),
  created_at timestamptz not null default now(),
  check (requester_id <> receiver_id)
);
create unique index friendships_pair_key on public.friendships (least(requester_id, receiver_id), greatest(requester_id, receiver_id));
create index friendships_requester_idx on public.friendships (requester_id);
create index friendships_receiver_idx on public.friendships (receiver_id, status);
grant select, insert, delete on public.friendships to authenticated;
grant update (status) on public.friendships to authenticated;
grant all on public.friendships to service_role;
alter table public.friendships enable row level security;
create policy "participants view friendships" on public.friendships for select to authenticated
  using (requester_id = (select auth.uid()) or receiver_id = (select auth.uid()));
create policy "send friend request" on public.friendships for insert to authenticated
  with check (requester_id = (select auth.uid()) and status = 'pending'
              and not public.is_blocked_between(requester_id, receiver_id));
create policy "receiver accepts request" on public.friendships for update to authenticated
  using (receiver_id = (select auth.uid()) and status = 'pending')
  with check (receiver_id = (select auth.uid()) and status = 'accepted');
create policy "participants remove friendship" on public.friendships for delete to authenticated
  using (requester_id = (select auth.uid()) or receiver_id = (select auth.uid()));

create or replace function public.handle_new_block()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  delete from public.friendships
  where (requester_id = new.blocker_id and receiver_id = new.blocked_id)
     or (requester_id = new.blocked_id and receiver_id = new.blocker_id);
  return new;
end; $$;
revoke execute on function public.handle_new_block() from public, anon, authenticated;
create trigger on_user_block_created after insert on public.user_blocks
  for each row execute function public.handle_new_block();

-- ============ SERVERS ============
create table public.servers (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 50),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  icon_url text,
  color text not null default '#8b7cff',
  invite_code text not null unique default substr(replace(gen_random_uuid()::text, '-', ''), 1, 10),
  created_at timestamptz not null default now()
);
create index servers_owner_idx on public.servers (owner_id);

create table public.server_members (
  server_id uuid not null references public.servers(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'admin', 'moderator', 'member')),
  joined_at timestamptz not null default now(),
  primary key (server_id, user_id)
);
create index server_members_user_idx on public.server_members (user_id, server_id);

create or replace function public.role_rank(_role text)
returns int language sql immutable set search_path = public as $$
  select case _role when 'owner' then 3 when 'admin' then 2 when 'moderator' then 1 when 'member' then 0 else -1 end;
$$;

create or replace function public.user_server_ids()
returns setof uuid language sql stable security definer set search_path = public as $$
  select server_id from public.server_members where user_id = (select auth.uid());
$$;
revoke execute on function public.user_server_ids() from public, anon;
grant execute on function public.user_server_ids() to authenticated, service_role;

create or replace function public.my_server_rank(_server uuid)
returns int language sql stable security definer set search_path = public as $$
  select coalesce((select public.role_rank(role) from public.server_members
                   where server_id = _server and user_id = (select auth.uid())), -1);
$$;
revoke execute on function public.my_server_rank(uuid) from public, anon;
grant execute on function public.my_server_rank(uuid) to authenticated, service_role;

grant select, insert, delete on public.servers to authenticated;
grant update (name, icon_url, color) on public.servers to authenticated;
grant all on public.servers to service_role;
alter table public.servers enable row level security;
create policy "members view servers" on public.servers for select to authenticated
  using (id in (select public.user_server_ids()) or owner_id = (select auth.uid()));
create policy "create own servers" on public.servers for insert to authenticated with check (owner_id = (select auth.uid()));
create policy "admins update server" on public.servers for update to authenticated
  using (public.my_server_rank(id) >= 2) with check (public.my_server_rank(id) >= 2);
create policy "owner deletes server" on public.servers for delete to authenticated using (owner_id = (select auth.uid()));

grant select, delete on public.server_members to authenticated;
grant all on public.server_members to service_role;
alter table public.server_members enable row level security;
create policy "members view memberships" on public.server_members for select to authenticated
  using (server_id in (select public.user_server_ids()));
create policy "leave or kick lower roles" on public.server_members for delete to authenticated
  using ((user_id = (select auth.uid()) and role <> 'owner')
      or (public.my_server_rank(server_id) >= 1 and public.my_server_rank(server_id) > public.role_rank(role)));

create or replace function public.join_server(_code text)
returns uuid language plpgsql security definer set search_path = public as $$
declare _server uuid; _uid uuid := auth.uid();
begin
  if _uid is null then raise exception 'not signed in'; end if;
  select id into _server from public.servers where invite_code = lower(btrim(_code));
  if _server is null then raise exception 'invalid invite code'; end if;
  insert into public.server_members (server_id, user_id, role) values (_server, _uid, 'member')
  on conflict do nothing;
  return _server;
end; $$;
revoke execute on function public.join_server(text) from public, anon;
grant execute on function public.join_server(text) to authenticated, service_role;

create or replace function public.set_member_role(_server uuid, _user uuid, _role text)
returns void language plpgsql security definer set search_path = public as $$
declare _mine int := public.my_server_rank(_server); _target int;
begin
  if _role not in ('admin', 'moderator', 'member') then raise exception 'invalid role'; end if;
  select public.role_rank(role) into _target from public.server_members where server_id = _server and user_id = _user;
  if _target is null then raise exception 'member not found'; end if;
  if _mine < 2 or _mine <= _target or _mine <= public.role_rank(_role) then
    raise exception 'not allowed';
  end if;
  update public.server_members set role = _role where server_id = _server and user_id = _user;
end; $$;
revoke execute on function public.set_member_role(uuid, uuid, text) from public, anon;
grant execute on function public.set_member_role(uuid, uuid, text) to authenticated, service_role;

-- ============ CHANNELS ============
create table public.channels (
  id uuid primary key default gen_random_uuid(),
  server_id uuid not null references public.servers(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 40),
  kind text not null check (kind in ('text', 'voice')),
  position int not null default 0,
  created_at timestamptz not null default now()
);
create index channels_server_idx on public.channels (server_id, position);
grant select, insert, delete on public.channels to authenticated;
grant update (name, position) on public.channels to authenticated;
grant all on public.channels to service_role;
alter table public.channels enable row level security;
create policy "members view channels" on public.channels for select to authenticated
  using (server_id in (select public.user_server_ids()));
create policy "admins create channels" on public.channels for insert to authenticated
  with check (public.my_server_rank(server_id) >= 2);
create policy "admins update channels" on public.channels for update to authenticated
  using (public.my_server_rank(server_id) >= 2) with check (public.my_server_rank(server_id) >= 2);
create policy "admins delete channels" on public.channels for delete to authenticated
  using (public.my_server_rank(server_id) >= 2);

create or replace function public.handle_new_server()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.server_members (server_id, user_id, role) values (new.id, new.owner_id, 'owner')
  on conflict do nothing;
  insert into public.channels (server_id, name, kind, position)
  values (new.id, 'عام', 'text', 0), (new.id, 'جلسة صوتية', 'voice', 1);
  return new;
end; $$;
revoke execute on function public.handle_new_server() from public, anon, authenticated;
create trigger on_server_created after insert on public.servers
  for each row execute function public.handle_new_server();

-- ============ BOTS ============
create table public.bots (
  id uuid primary key default gen_random_uuid(),
  server_id uuid not null references public.servers(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 32),
  description text not null default '' check (char_length(description) <= 200),
  color text not null default '#30c9a4',
  prefix text not null default '!' check (prefix ~ '^[^\s]{1,3}$'),
  enabled boolean not null default true,
  channel_id uuid references public.channels(id) on delete set null,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index bots_server_idx on public.bots (server_id);
create index bots_channel_idx on public.bots (channel_id);
create index bots_created_by_idx on public.bots (created_by);
grant select, insert, delete on public.bots to authenticated;
grant update (name, description, color, prefix, enabled, channel_id) on public.bots to authenticated;
grant all on public.bots to service_role;
alter table public.bots enable row level security;
create policy "members view bots" on public.bots for select to authenticated
  using (server_id in (select public.user_server_ids()));
create policy "admins add bots" on public.bots for insert to authenticated
  with check (public.my_server_rank(server_id) >= 2 and created_by = (select auth.uid()));
create policy "admins update bots" on public.bots for update to authenticated
  using (public.my_server_rank(server_id) >= 2) with check (public.my_server_rank(server_id) >= 2);
create policy "admins delete bots" on public.bots for delete to authenticated
  using (public.my_server_rank(server_id) >= 2);

create table public.bot_commands (
  id uuid primary key default gen_random_uuid(),
  bot_id uuid not null references public.bots(id) on delete cascade,
  command text not null check (command ~ '^[^\s]{1,24}$'),
  response text not null check (char_length(response) between 1 and 1000),
  min_role text not null default 'member' check (min_role in ('owner', 'admin', 'moderator', 'member')),
  enabled boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index bot_commands_unique on public.bot_commands (bot_id, lower(command));
grant select, insert, delete on public.bot_commands to authenticated;
grant update (command, response, min_role, enabled) on public.bot_commands to authenticated;
grant all on public.bot_commands to service_role;
alter table public.bot_commands enable row level security;
create policy "members view bot commands" on public.bot_commands for select to authenticated
  using (bot_id in (select id from public.bots where server_id in (select public.user_server_ids())));
create policy "admins add bot commands" on public.bot_commands for insert to authenticated
  with check (exists (select 1 from public.bots b where b.id = bot_id and public.my_server_rank(b.server_id) >= 2));
create policy "admins update bot commands" on public.bot_commands for update to authenticated
  using (exists (select 1 from public.bots b where b.id = bot_id and public.my_server_rank(b.server_id) >= 2))
  with check (exists (select 1 from public.bots b where b.id = bot_id and public.my_server_rank(b.server_id) >= 2));
create policy "admins delete bot commands" on public.bot_commands for delete to authenticated
  using (exists (select 1 from public.bots b where b.id = bot_id and public.my_server_rank(b.server_id) >= 2));

-- ============ MESSAGES ============
create table public.messages (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid references public.profiles(id) on delete cascade,
  bot_id uuid references public.bots(id) on delete cascade,
  channel_id uuid references public.channels(id) on delete cascade,
  recipient_id uuid references public.profiles(id) on delete cascade,
  content text not null default '' check (char_length(content) <= 4000),
  attachment_path text,
  attachment_type text check (attachment_type in ('image', 'audio', 'file')),
  attachment_name text,
  created_at timestamptz not null default now(),
  check ((channel_id is not null) <> (recipient_id is not null)),
  check (sender_id is not null or bot_id is not null),
  check (char_length(content) > 0 or attachment_path is not null)
);
create index messages_channel_idx on public.messages (channel_id, created_at);
create index messages_recipient_idx on public.messages (recipient_id, created_at);
create index messages_sender_idx on public.messages (sender_id, created_at);
create index messages_bot_idx on public.messages (bot_id);
create index messages_attachment_idx on public.messages (attachment_path) where attachment_path is not null;
grant select, insert, delete on public.messages to authenticated;
grant all on public.messages to service_role;
alter table public.messages enable row level security;
create policy "read own dms and member channels" on public.messages for select to authenticated
  using (sender_id = (select auth.uid()) or recipient_id = (select auth.uid())
      or channel_id in (select c.id from public.channels c where c.server_id in (select public.user_server_ids())));
create policy "send messages" on public.messages for insert to authenticated
  with check (
    sender_id = (select auth.uid()) and bot_id is null
    and (attachment_path is null or attachment_path like ((select auth.uid())::text || '/%'))
    and (
      (channel_id is not null and channel_id in (
          select c.id from public.channels c
          where c.kind = 'text' and c.server_id in (select public.user_server_ids())))
      or (recipient_id is not null and exists (
          select 1 from public.friendships f where f.status = 'accepted'
            and ((f.requester_id = (select auth.uid()) and f.receiver_id = recipient_id)
              or (f.receiver_id = (select auth.uid()) and f.requester_id = recipient_id))))
    ));
create policy "delete own or moderate" on public.messages for delete to authenticated
  using (sender_id = (select auth.uid())
      or (channel_id is not null and public.my_server_rank((select c.server_id from public.channels c where c.id = channel_id)) >= 1));

create or replace function public.handle_bot_commands()
returns trigger language plpgsql security definer set search_path = public as $$
declare _server uuid; _rank int; _word text; _name text; _sname text; r record;
begin
  if new.channel_id is null or new.bot_id is not null or new.sender_id is null then return new; end if;
  _word := lower(split_part(btrim(new.content), ' ', 1));
  if _word = '' then return new; end if;
  select c.server_id, s.name into _server, _sname
    from public.channels c join public.servers s on s.id = c.server_id where c.id = new.channel_id;
  select public.role_rank(role) into _rank from public.server_members where server_id = _server and user_id = new.sender_id;
  select display_name into _name from public.profiles where id = new.sender_id;
  for r in
    select b.id as bot_id, c.response from public.bots b join public.bot_commands c on c.bot_id = b.id
    where b.server_id = _server and b.enabled and c.enabled
      and (b.channel_id is null or b.channel_id = new.channel_id)
      and lower(b.prefix || c.command) = _word
      and coalesce(_rank, -1) >= public.role_rank(c.min_role)
    limit 3
  loop
    insert into public.messages (bot_id, channel_id, content, created_at)
    values (r.bot_id, new.channel_id,
            replace(replace(r.response, '{user}', coalesce(_name, '')), '{server}', coalesce(_sname, '')),
            clock_timestamp());
  end loop;
  return new;
end; $$;
revoke execute on function public.handle_bot_commands() from public, anon, authenticated;
create trigger on_message_bot_commands after insert on public.messages
  for each row execute function public.handle_bot_commands();

-- ============ CALLS ============
create or replace function public._call_room_access(_user uuid, _room text)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare parts text[] := string_to_array(_room, ':');
begin
  if _user is null or parts is null then return false; end if;
  if parts[1] = 'channel' and array_length(parts, 1) = 2 then
    return exists (select 1 from public.channels c join public.server_members m on m.server_id = c.server_id
                   where c.id::text = parts[2] and c.kind = 'voice' and m.user_id = _user);
  elsif parts[1] = 'dm' and array_length(parts, 1) = 3 then
    if parts[2] >= parts[3] or _user::text not in (parts[2], parts[3]) then return false; end if;
    return exists (select 1 from public.friendships f where f.status = 'accepted'
                   and ((f.requester_id::text = parts[2] and f.receiver_id::text = parts[3])
                     or (f.requester_id::text = parts[3] and f.receiver_id::text = parts[2])));
  end if;
  return false;
end; $$;
revoke execute on function public._call_room_access(uuid, text) from public, anon, authenticated;

create or replace function public.can_access_call_room(_room text)
returns boolean language sql stable security definer set search_path = public as $$
  select public._call_room_access((select auth.uid()), _room);
$$;
revoke execute on function public.can_access_call_room(text) from public, anon;
grant execute on function public.can_access_call_room(text) to authenticated, service_role;

create or replace function public.peer_in_call_room(_peer uuid, _room text)
returns boolean language sql stable security definer set search_path = public as $$
  select public._call_room_access((select auth.uid()), _room) and public._call_room_access(_peer, _room);
$$;
revoke execute on function public.peer_in_call_room(uuid, text) from public, anon;
grant execute on function public.peer_in_call_room(uuid, text) to authenticated, service_role;

create table public.call_participants (
  room_id text not null,
  user_id uuid not null references public.profiles(id) on delete cascade,
  active boolean not null default true,
  muted boolean not null default false,
  camera boolean not null default false,
  sharing boolean not null default false,
  screen_stream_id text,
  last_seen timestamptz not null default now(),
  primary key (room_id, user_id)
);
create index call_participants_user_idx on public.call_participants (user_id);
grant select, insert, update on public.call_participants to authenticated;
grant all on public.call_participants to service_role;
alter table public.call_participants enable row level security;
create policy "room members view participants" on public.call_participants for select to authenticated
  using (public.can_access_call_room(room_id));
create policy "join rooms you can access" on public.call_participants for insert to authenticated
  with check (user_id = (select auth.uid()) and public.can_access_call_room(room_id));
create policy "update own participation" on public.call_participants for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and public.can_access_call_room(room_id));

create table public.call_signals (
  id uuid primary key default gen_random_uuid(),
  room_id text not null,
  from_id uuid not null references public.profiles(id) on delete cascade,
  to_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null check (kind in ('ring', 'decline', 'description', 'candidate', 'bye')),
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index call_signals_to_idx on public.call_signals (to_id, created_at);
create index call_signals_from_idx on public.call_signals (from_id);
grant select, insert, delete on public.call_signals to authenticated;
grant all on public.call_signals to service_role;
alter table public.call_signals enable row level security;
create policy "recipient reads signals" on public.call_signals for select to authenticated using (to_id = (select auth.uid()));
create policy "send signals inside shared rooms" on public.call_signals for insert to authenticated
  with check (from_id = (select auth.uid()) and from_id <> to_id and public.peer_in_call_room(to_id, room_id));
create policy "recipient clears signals" on public.call_signals for delete to authenticated using (to_id = (select auth.uid()));

-- ============ REALTIME ============
alter publication supabase_realtime add table public.messages;
alter publication supabase_realtime add table public.friendships;
alter publication supabase_realtime add table public.server_members;
alter publication supabase_realtime add table public.channels;
alter publication supabase_realtime add table public.call_participants;
alter publication supabase_realtime add table public.call_signals;

-- ============ STORAGE POLICIES ============
create policy "users upload own avatar files" on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "users read own avatar files" on storage.objects for select to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "users delete own avatar files" on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "users upload own attachments" on storage.objects for insert to authenticated
  with check (bucket_id = 'attachments' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "read attachments of readable messages" on storage.objects for select to authenticated
  using (bucket_id = 'attachments' and (
    (storage.foldername(name))[1] = (select auth.uid())::text
    or exists (select 1 from public.messages m where m.attachment_path = name)));