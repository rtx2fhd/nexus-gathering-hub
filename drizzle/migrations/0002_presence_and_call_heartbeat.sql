alter table public.profiles add column last_seen_at timestamptz;
grant update (last_seen_at) on public.profiles to authenticated;

create or replace function public.touch_call_participant()
returns trigger language plpgsql set search_path = public as $$
begin
  new.last_seen := now();
  return new;
end; $$;
revoke execute on function public.touch_call_participant() from public, anon, authenticated;
create trigger call_participants_touch before insert or update on public.call_participants
  for each row execute function public.touch_call_participant();

create or replace function public.touch_presence()
returns timestamptz language plpgsql security definer set search_path = public as $$
declare _now timestamptz := now();
begin
  update public.profiles set last_seen_at = _now where id = auth.uid();
  return _now;
end; $$;
revoke execute on function public.touch_presence() from public, anon;
grant execute on function public.touch_presence() to authenticated, service_role;