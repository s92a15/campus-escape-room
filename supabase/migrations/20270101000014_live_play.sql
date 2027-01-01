alter table public.stage_progress add column help_requested boolean not null default false;

create table public.room_rescues (
  id uuid not null unique default gen_random_uuid(),
  room_id text not null references public.room_sessions(id) on delete cascade,
  participant_id text not null,
  stage_id text not null,
  previous_progress jsonb,
  expected_progress jsonb not null,
  primary key (room_id, participant_id)
);
alter table public.room_rescues enable row level security;
revoke all on public.room_rescues from public, anon, authenticated;

create function public.rpc_request_arrival_help(p_room_id text, p_session_token text, p_stage_id text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_room public.room_sessions;
  v_participant text;
  v_block text;
begin
  select * into strict v_room from public.room_sessions where id = p_room_id for share;
  select case when v_room.play_mode = 'TEAM' then team_id else id end into v_participant
    from public.players where room_id = p_room_id and session_token = p_session_token and not is_kicked;
  if v_participant is null then raise exception '無效的玩家身分'; end if;
  v_block := public.stage_block(v_room, v_participant, p_stage_id);
  if v_block is not null then raise exception '%', v_block; end if;
  if not exists (select from jsonb_array_elements(v_room.blueprint_snapshot->'stages') stage
    where stage->>'id' = p_stage_id and stage->>'arrivalMode' = 'QR_CODE') or not exists (
    select from public.stage_progress where room_id = p_room_id and participant_id = v_participant
    and stage_id = p_stage_id and status = 'NAVIGATING'
  ) then raise exception '請先選擇需要掃碼的關卡。'; end if;
  update public.stage_progress set help_requested = true
    where room_id = p_room_id and participant_id = v_participant and stage_id = p_stage_id and not help_requested;
end;
$$;

create function public.rescue_progress(p_room_id text, p_participant_id text)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_agg(to_jsonb(progress) order by stage_id) from public.stage_progress progress
    where room_id = p_room_id and participant_id = p_participant_id;
$$;

create function public.rpc_host_rescue(p_room_id text, p_participant_id text, p_stage_id text, p_action text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_room public.room_sessions;
  v_block text;
  v_before jsonb;
  v_id uuid;
begin
  select * into strict v_room from public.room_sessions where id = p_room_id and host_id = auth.uid() for share;
  if v_room.status in ('ENDED','ARCHIVED') then raise exception '遊戲已結束。'; end if;
  if p_action is null or p_action not in ('arrive','clear') then raise exception '無效的操作'; end if;
  v_block := public.stage_block(v_room, p_participant_id, p_stage_id, true);
  if v_block is not null then raise exception '%', v_block; end if;
  select to_jsonb(progress) into v_before from public.stage_progress progress where room_id = p_room_id
    and participant_id = p_participant_id and stage_id = p_stage_id;
  if v_before->>'status' = 'CLEARED' or (p_action = 'arrive' and v_before->>'status' = 'SOLVING') then return null; end if;
  perform public.rpc_host_override_progress(p_room_id, p_participant_id, p_stage_id, p_action);
  update public.stage_progress set help_requested = false where room_id = p_room_id and participant_id = p_participant_id
    and stage_id = p_stage_id and help_requested;
  insert into public.room_rescues(room_id, participant_id, stage_id, previous_progress, expected_progress)
    values (p_room_id, p_participant_id, p_stage_id, v_before, public.rescue_progress(p_room_id, p_participant_id))
    on conflict (room_id, participant_id) do update set id = excluded.id, stage_id = excluded.stage_id,
      previous_progress = excluded.previous_progress, expected_progress = excluded.expected_progress
    returning id into v_id;
  return v_id;
end;
$$;

create function public.rpc_host_undo_rescue(p_room_id text, p_rescue_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_room public.room_sessions;
  v_rescue public.room_rescues;
  v_block text;
begin
  select * into strict v_room from public.room_sessions where id = p_room_id and host_id = auth.uid() for share;
  if v_room.status in ('ENDED','ARCHIVED') then raise exception '遊戲已結束。'; end if;
  select * into v_rescue from public.room_rescues where room_id = p_room_id and id = p_rescue_id;
  if not found then raise exception '這次救援已失效。'; end if;
  v_block := public.stage_block(v_room, v_rescue.participant_id, v_rescue.stage_id, true);
  if v_block is not null then raise exception '%', v_block; end if;
  delete from public.room_rescues where room_id = p_room_id and id = p_rescue_id;
  if not found or v_rescue.expected_progress is distinct from public.rescue_progress(p_room_id, v_rescue.participant_id)
    then raise exception '已有新進度，無法復原這次救援。'; end if;
  delete from public.stage_progress where room_id = p_room_id and participant_id = v_rescue.participant_id and stage_id = v_rescue.stage_id;
  if v_rescue.previous_progress is not null then
    insert into public.stage_progress select * from jsonb_populate_record(null::public.stage_progress, v_rescue.previous_progress);
  end if;
  delete from public.stage_first_clears where room_id = p_room_id and stage_id = v_rescue.stage_id
    and participant_id = v_rescue.participant_id and not exists (select from public.stage_progress
      where room_id = p_room_id and stage_id = v_rescue.stage_id and status = 'CLEARED');
end;
$$;

alter function public.rpc_get_player_state(text,text) rename to player_state_snapshot;
revoke all on function public.player_state_snapshot(text,text) from public, anon, authenticated;

create function public.rpc_get_player_state(p_room_id text, p_session_token text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_state jsonb := public.player_state_snapshot(p_room_id, p_session_token);
  v_stages jsonb;
  v_names jsonb;
begin
  if v_state is null then return null; end if;
  select jsonb_agg(display_name order by id) into v_names from public.players where room_id = p_room_id and not is_kicked;
  select jsonb_agg(item || jsonb_build_object(
    'locationNote', coalesce(stage->>'locationNote',''), 'firstClearAvailable', first_clear.stage_id is null,
    'helpRequested', coalesce(progress.status = 'NAVIGATING' and progress.help_requested, false)
  ) order by position_index) into v_stages
  from public.room_sessions room
  cross join lateral jsonb_array_elements(room.blueprint_snapshot->'stages') stage
  join jsonb_array_elements(v_state->'stages') with ordinality as views(item,position_index) on item->>'id' = stage->>'id'
  left join public.stage_first_clears first_clear on first_clear.room_id = room.id and first_clear.stage_id = item->>'id'
  left join public.stage_progress progress on progress.room_id = room.id and progress.stage_id = item->>'id'
    and progress.participant_id = v_state->>'participantId'
  where room.id = p_room_id;
  return v_state || jsonb_build_object('stages', coalesce(v_stages,'[]'), 'joinedNames', coalesce(v_names,'[]'));
end;
$$;

revoke all on function public.rescue_progress(text,text), public.rpc_host_rescue(text,text,text,text),
  public.rpc_host_undo_rescue(text,uuid), public.rpc_request_arrival_help(text,text,text), public.rpc_get_player_state(text,text)
  from public, anon, authenticated;
grant execute on function public.rpc_host_rescue(text,text,text,text), public.rpc_host_undo_rescue(text,uuid) to authenticated;
grant execute on function public.rpc_request_arrival_help(text,text,text), public.rpc_get_player_state(text,text) to anon, authenticated;
