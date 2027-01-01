create or replace function public.stage_block(p_room public.room_sessions, p_participant text, p_stage_id text, p_override boolean default false)
returns text language plpgsql set search_path = '' as $$
declare
  v_stage jsonb;
  v_progress public.stage_progress;
begin
  if p_override and p_room.status in ('ENDED', 'ARCHIVED') then return '遊戲已結束。'; end if;
  if p_override and p_room.status not in ('PLAYING', 'PAUSED') then return '開賽後才能救援與調分。'; end if;
  if p_room.play_mode = 'TEAM' then
    perform from public.teams where room_id = p_room.id and id = p_participant for update;
    if not found then return '請等待主持人分組。'; end if;
  else
    perform from public.players where room_id = p_room.id and id = p_participant and not is_kicked for update;
    if not found then return '找不到參賽者'; end if;
  end if;
  select stage into v_stage from jsonb_array_elements(p_room.blueprint_snapshot->'stages') stage where stage->>'id' = p_stage_id;
  if not found then return '找不到關卡'; end if;
  select * into v_progress from public.stage_progress where room_id = p_room.id and participant_id = p_participant and stage_id = p_stage_id for update;
  if not p_override then
    if p_room.status <> 'PLAYING' then return '遊戲暫停、尚未開始或已結束。'; end if;
    if public.game_elapsed_ms(p_room, clock_timestamp()) >= p_room.time_limit_sec::bigint * 1000 then
      return '遊戲時間已到，請等待主持人加時。';
    end if;
  end if;
  if v_progress.status = 'CLEARED' then return null; end if;
  if p_room.play_mode = 'TEAM' and not p_room.allow_split_team and exists (
    select from public.stage_progress where room_id = p_room.id and participant_id = p_participant
      and stage_id <> p_stage_id and status in ('NAVIGATING', 'SOLVING')
  ) then return '本場不可分頭挑戰，請先與隊友完成進行中的關卡。'; end if;
  if not p_override and v_progress.host_override_note is null and not public.stage_available(p_room, p_participant, v_stage) then
    return '此關尚未解鎖。';
  end if;
  return null;
end;
$$;

create or replace function public.rpc_host_adjust_score(p_room_id text, p_participant_id text, p_delta integer, p_note text default '')
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_room public.room_sessions;
begin
  select * into v_room from public.room_sessions where id = p_room_id and host_id = auth.uid() for share;
  if not found then raise exception '無權操作此房間'; end if;
  if v_room.status in ('ENDED', 'ARCHIVED') then raise exception '遊戲已結束。'; end if;
  if v_room.status not in ('PLAYING', 'PAUSED') then raise exception '開賽後才能救援與調分。'; end if;
  if v_room.play_mode = 'TEAM' then
    update public.teams set score_adjustment = score_adjustment + p_delta where room_id = p_room_id and id = p_participant_id;
  else
    update public.players set score_adjustment = score_adjustment + p_delta where room_id = p_room_id and id = p_participant_id and not is_kicked;
  end if;
  if not found then raise exception '找不到參賽者'; end if;
  insert into public.event_logs (id, room_id, actor_type, actor_id, event_type, payload)
  values ('ev_' || public.gen_safe_code(10), p_room_id, 'HOST', auth.uid()::text, 'HOST_OVERRIDE',
    jsonb_build_object('participantId', p_participant_id, 'delta', p_delta, 'note', p_note));
end;
$$;
