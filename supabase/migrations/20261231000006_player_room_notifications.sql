create or replace function public.notify_player_room_changed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_room_id text;
begin
  if tg_table_name = 'room_sessions' then
    v_room_id := case when tg_op = 'DELETE' then old.id else new.id end;
  else
    v_room_id := case when tg_op = 'DELETE' then old.room_id else new.room_id end;
  end if;
  perform realtime.send('{}'::jsonb, 'changed', 'player-room:' || v_room_id, false);
  return null;
exception when others then
  raise warning 'Player notification unavailable (%); clients will poll', sqlstate;
  return null;
end;
$$;

create trigger player_room_status_changed
after update or delete on public.room_sessions
for each row execute function public.notify_player_room_changed();

create trigger player_room_progress_changed
after insert or update or delete on public.stage_progress
for each row execute function public.notify_player_room_changed();

create trigger player_room_broadcast_changed
after insert or update or delete on public.broadcasts
for each row execute function public.notify_player_room_changed();

create trigger player_room_teams_changed
after insert or update or delete on public.teams
for each row execute function public.notify_player_room_changed();

create trigger player_room_members_changed
after insert or delete or update of team_id, display_name, is_kicked, session_token on public.players
for each row execute function public.notify_player_room_changed();
