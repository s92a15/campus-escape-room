alter table public.players add column score_adjustment integer not null default 0;
alter table public.stage_progress add column cleared_elapsed_ms bigint;

create table public.stage_first_clears (
  room_id text not null references public.room_sessions(id) on delete cascade,
  stage_id text not null,
  participant_id text not null,
  primary key (room_id, stage_id)
);
alter table public.stage_first_clears enable row level security;
revoke all on public.stage_first_clears from anon, authenticated;

insert into public.stage_first_clears (room_id, stage_id, participant_id)
select distinct on (room_id, stage_id) room_id, stage_id, participant_id
from public.stage_progress where status = 'CLEARED'
order by room_id, stage_id, cleared_at, participant_id;

update public.stage_progress progress set cleared_elapsed_ms = greatest(0,
  floor(extract(epoch from (progress.cleared_at - room.started_at)) * 1000)::bigint - room.total_paused_ms)
from public.room_sessions room where progress.room_id = room.id and progress.status = 'CLEARED';

create trigger player_room_solo_adjusted after update of score_adjustment on public.players
for each row execute function public.notify_player_room_changed();

create function public.game_elapsed_ms(p_room public.room_sessions, p_now timestamptz)
returns bigint language sql immutable set search_path = '' as $$
  select greatest(0, floor(extract(epoch from (
    coalesce(p_room.ended_at, p_room.paused_at, p_now) - p_room.started_at
  )) * 1000)::bigint - p_room.total_paused_ms);
$$;

create function public.rpc_host_room_clock(p_room_id text, p_status text default null, p_add_seconds integer default null)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  v_room public.room_sessions;
  v_now timestamptz;
begin
  select * into strict v_room from public.room_sessions where id = p_room_id and host_id = auth.uid() for update;
  v_now := clock_timestamp();
  if p_add_seconds is not null then
    update public.room_sessions set time_limit_sec = greatest(0,
      greatest(time_limit_sec, public.game_elapsed_ms(v_room, v_now) / 1000) + p_add_seconds) where id = p_room_id;
    return;
  end if;
  if p_status = 'PLAYING' and v_room.play_mode = 'TEAM' and exists (
    select from public.players where room_id = p_room_id and not is_kicked and team_id is null
  ) then raise exception '請先完成隨機分組。'; end if;
  if p_status = 'PLAYING' then v_room.started_at := coalesce(v_room.started_at, v_now); end if;
  if p_status = 'PAUSED' then v_room.paused_at := coalesce(v_room.paused_at, v_now); end if;
  if p_status in ('PLAYING', 'ENDED') and v_room.paused_at is not null then
    v_room.total_paused_ms := v_room.total_paused_ms + greatest(0, floor(extract(epoch from (v_now - v_room.paused_at)) * 1000)::bigint);
    v_room.paused_at := null;
  end if;
  update public.room_sessions set status = p_status, started_at = v_room.started_at, paused_at = v_room.paused_at,
    total_paused_ms = v_room.total_paused_ms, ended_at = case when p_status = 'ENDED' then v_now else v_room.ended_at end
  where id = p_room_id;
end;
$$;
revoke all on function public.rpc_host_room_clock(text,text,integer) from public, anon;
grant execute on function public.rpc_host_room_clock(text,text,integer) to authenticated;

create function public.recommended_start(p_blueprint jsonb, p_index integer)
returns text language sql immutable set search_path = '' as $$
  select ids[case when p_blueprint->>'orderMode' = 'SEQUENTIAL' then 1 else 1 + p_index % nullif(cardinality(ids), 0) end]
  from (select array_agg(stage->>'id' order by (stage->>'orderIndex')::integer) ids
    from jsonb_array_elements(p_blueprint->'stages') stage where not coalesce((stage->>'isFinalStage')::boolean, false)) normal;
$$;

create function public.stage_available(p_room public.room_sessions, p_participant text, p_stage jsonb)
returns boolean language sql stable set search_path = '' as $$
  select not exists (
    select from jsonb_array_elements(p_room.blueprint_snapshot->'stages') prior_stage
    where not coalesce((prior_stage->>'isFinalStage')::boolean, false)
      and (coalesce((p_stage->>'isFinalStage')::boolean, false) or
        (p_room.blueprint_snapshot->>'orderMode' = 'SEQUENTIAL' and
        (prior_stage->>'orderIndex')::integer < (p_stage->>'orderIndex')::integer))
      and not exists (select from public.stage_progress progress where progress.room_id = p_room.id
        and progress.participant_id = p_participant and progress.stage_id = prior_stage->>'id' and progress.status = 'CLEARED')
  );
$$;

create function public.stage_block(p_room public.room_sessions, p_participant text, p_stage_id text, p_override boolean default false)
returns text language plpgsql set search_path = '' as $$
declare
  v_stage jsonb;
  v_progress public.stage_progress;
begin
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
revoke all on function public.stage_block(public.room_sessions,text,text,boolean) from public, anon, authenticated;

create function public.finish_stage(p_room public.room_sessions, p_stage jsonb, p_progress public.stage_progress, p_player_id text)
returns public.stage_progress language plpgsql set search_path = '' as $$
declare
  v_now timestamptz := clock_timestamp();
  v_first boolean;
  v_penalty integer;
  v_result public.stage_progress;
begin
  if p_progress.status = 'CLEARED' then return p_progress; end if;
  insert into public.stage_first_clears (room_id, stage_id, participant_id)
    values (p_room.id, p_progress.stage_id, p_progress.participant_id) on conflict do nothing;
  v_first := found and p_player_id is not null and coalesce((p_stage->>'firstBloodBonus')::integer, 0) > 0;
  select coalesce(sum((hint->>'penaltyPoints')::integer), 0) into v_penalty from (
    select hint from jsonb_array_elements(p_stage->'puzzleHints') hint where p_progress.unlocked_hint_ids ? (hint->>'id')
    union all
    select hint from jsonb_array_elements(p_stage->'routeHints') hint where p_progress.unlocked_route_hint_ids ? (hint->>'id')
  ) opened;
  update public.stage_progress set status = 'CLEARED', cleared_at = v_now,
    cleared_elapsed_ms = public.game_elapsed_ms(p_room, v_now), cooldown_until = null, consecutive_wrong = 0,
    earned_score = coalesce((p_stage->>'baseScore')::integer, 100)
      + case when v_first then (p_stage->>'firstBloodBonus')::integer else 0 end - v_penalty,
    is_first_blood = v_first, cleared_by_player_id = p_player_id
  where id = p_progress.id returning * into strict v_result;
  return v_result;
end;
$$;
revoke all on function public.finish_stage(public.room_sessions,jsonb,public.stage_progress,text) from public, anon, authenticated;

create or replace function public.rpc_host_adjust_score(p_room_id text, p_participant_id text, p_delta integer, p_note text default '')
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_mode text;
begin
  select play_mode into v_mode from public.room_sessions where id = p_room_id and host_id = auth.uid() for share;
  if not found then raise exception '無權操作此房間'; end if;
  if v_mode = 'TEAM' then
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

create or replace function public.rpc_host_override_progress(p_room_id text, p_participant_id text, p_stage_id text, p_action text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_room public.room_sessions;
  v_stage jsonb;
  v_block text;
  v_progress public.stage_progress;
begin
  select * into v_room from public.room_sessions where id = p_room_id and host_id = auth.uid() for share;
  if not found then raise exception '無權操作此房間'; end if;
  if p_action not in ('arrive','clear') then raise exception '無效的操作'; end if;
  v_block := public.stage_block(v_room, p_participant_id, p_stage_id, true);
  if v_block is not null then raise exception '%', v_block; end if;
  select stage into v_stage from jsonb_array_elements(v_room.blueprint_snapshot->'stages') stage where stage->>'id' = p_stage_id;
  insert into public.stage_progress (id, room_id, participant_id, stage_id, status, started_navigating_at, arrived_at, host_override_note)
    values ('pr_' || public.gen_safe_code(10), p_room_id, p_participant_id, p_stage_id, 'SOLVING', clock_timestamp(), clock_timestamp(),
      case when p_action = 'arrive' then '主持人手動解鎖到達' else '主持人補發徽章通關' end)
  on conflict (room_id, participant_id, stage_id) do update set status = 'SOLVING',
    arrived_at = coalesce(stage_progress.arrived_at, excluded.arrived_at), host_override_note = excluded.host_override_note
    where stage_progress.status <> 'CLEARED' returning * into v_progress;
  if found and p_action = 'clear' then perform public.finish_stage(v_room, v_stage, v_progress, null); end if;
end;
$$;

create or replace function public.rpc_join_room(
  p_room_code text,
  p_display_name text,
  p_student_meta text default '',
  p_team_id text default null,
  p_new_team_name text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_room public.room_sessions;
  v_team_id text := nullif(p_team_id, '');
  v_player_id text := 'pl_' || public.gen_safe_code(10);
  v_token text := 'tok_' || gen_random_uuid()::text;
  v_name text := btrim(p_display_name);
begin
  select * into v_room from public.room_sessions where upper(room_code) = upper(btrim(p_room_code)) for update;
  if not found then raise exception '找不到此房間代碼'; end if;
  if v_room.status in ('ENDED', 'ARCHIVED') then raise exception '此場次已結束'; end if;
  if v_room.status <> 'WAITING' and not v_room.allow_late_join then raise exception '本場次已開賽，不開放遲到加入'; end if;
  if v_name = '' then raise exception '請輸入暱稱'; end if;

  if exists (select 1 from public.players where room_id = v_room.id and lower(display_name) = lower(v_name) and not is_kicked) then
    raise exception '此暱稱已被使用，請換一個名稱';
  end if;

  if v_room.play_mode = 'TEAM' then
    if coalesce(btrim(p_new_team_name), '') <> '' then
      if v_room.team_rule <> 'PLAYER_CREATE' then raise exception '本場不開放自行建隊。'; end if;
      v_team_id := 'tm_' || public.gen_safe_code(8);
      insert into public.teams (id, room_id, name, recommended_start_stage_id)
      select v_team_id, v_room.id, btrim(p_new_team_name), public.recommended_start(v_room.blueprint_snapshot, count(*)::integer)
      from public.teams where room_id = v_room.id;
    elsif v_room.team_rule = 'HOST_RANDOM' then
      if v_team_id is not null then raise exception '本場由主持人隨機分組。'; end if;
      select id into v_team_id from public.teams where room_id = v_room.id order by random() limit 1;
      if v_team_id is null and v_room.status <> 'WAITING' then raise exception '尚未分組。'; end if;
    else
      select id into v_team_id from public.teams where room_id = v_room.id and (v_team_id is null or id = v_team_id)
        order by created_at, id limit 1;
      if not found then raise exception '請選擇本場隊伍或建立隊伍。'; end if;
    end if;
  else
    v_team_id := null;
  end if;

  insert into public.players (id, room_id, team_id, display_name, student_meta, session_token)
  values (v_player_id, v_room.id, v_team_id, v_name, coalesce(p_student_meta, ''), v_token);

  insert into public.event_logs (id, room_id, actor_type, actor_id, event_type, payload)
  values ('ev_' || public.gen_safe_code(10), v_room.id, 'PLAYER', v_player_id, 'JOIN', jsonb_build_object('displayName', v_name));

  return jsonb_build_object('roomId', v_room.id, 'playerId', v_player_id, 'sessionToken', v_token);
end;
$$;

create or replace function public.rpc_host_randomize_teams(p_room_id text, p_team_count integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_room public.room_sessions;
  v_team_ids text[] := array[]::text[];
  v_p record;
  v_idx integer := 0;
  v_tid text;
  i integer;
begin
  select * into v_room from public.room_sessions where id = p_room_id and host_id = auth.uid() for update;
  if not found then raise exception '無權操作此房間'; end if;

  if v_room.play_mode <> 'TEAM' or v_room.team_rule <> 'HOST_RANDOM' or v_room.status <> 'WAITING' then
    raise exception '此場次無法隨機分組。';
  end if;
  delete from public.teams where room_id = p_room_id;

  for i in 1..greatest(1, p_team_count) loop
    v_tid := 'tm_' || public.gen_safe_code(8);
    insert into public.teams (id, room_id, name, recommended_start_stage_id)
    values (
      v_tid,
      p_room_id,
      '第 ' || i || ' 小隊',
      public.recommended_start(v_room.blueprint_snapshot, i - 1)
    );
    v_team_ids := array_append(v_team_ids, v_tid);
  end loop;

  for v_p in select id from public.players where room_id = p_room_id and not is_kicked order by random()
  loop
    update public.players
    set team_id = v_team_ids[1 + (v_idx % array_length(v_team_ids, 1))]
    where id = v_p.id;
    v_idx := v_idx + 1;
  end loop;
end;
$$;

create or replace function public.rpc_select_stage(
  p_room_id text,
  p_session_token text,
  p_stage_id text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_room public.room_sessions;
  v_player public.players;
  v_participant_id text;
  v_prog public.stage_progress;
  v_block text;
begin
  select * into strict v_room from public.room_sessions where id = p_room_id for share;
  select * into v_player from public.players where room_id = p_room_id and session_token = p_session_token and not is_kicked for update;
  if not found then raise exception '無效的玩家身分'; end if;
  v_participant_id := case when v_room.play_mode = 'TEAM' then v_player.team_id else v_player.id end;
  v_block := public.stage_block(v_room, v_participant_id, p_stage_id);
  if v_block is not null then raise exception '%', v_block; end if;
  select * into v_prog from public.stage_progress
  where room_id = p_room_id and participant_id = v_participant_id and stage_id = p_stage_id for update;

  if not found then
    insert into public.stage_progress (id, room_id, participant_id, stage_id, status, started_navigating_at)
    values ('pr_' || public.gen_safe_code(10), p_room_id, v_participant_id, p_stage_id, 'NAVIGATING', clock_timestamp());
  elsif v_prog.status in ('AVAILABLE', 'LOCKED') then
    update public.stage_progress set status = 'NAVIGATING', started_navigating_at = clock_timestamp() where id = v_prog.id;
  end if;

  insert into public.event_logs (id, room_id, actor_type, actor_id, event_type, payload)
  values ('ev_' || public.gen_safe_code(10), p_room_id, 'PLAYER', v_player.id, 'SELECT_STAGE', jsonb_build_object('stageId', p_stage_id));
end;
$$;

create or replace function public.rpc_verify_arrival(
  p_room_id text,
  p_session_token text,
  p_stage_id text,
  p_qr_token text default null,
  p_location_code text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_room public.room_sessions;
  v_player public.players;
  v_stage jsonb;
  v_participant_id text;
  v_prog public.stage_progress;
  v_mode text;
  v_block text;
begin
  select * into strict v_room from public.room_sessions where id = p_room_id for share;
  select * into v_player from public.players where room_id = p_room_id and session_token = p_session_token and not is_kicked for update;
  if not found then raise exception '無效的玩家身分'; end if;
  v_participant_id := case when v_room.play_mode = 'TEAM' then v_player.team_id else v_player.id end;
  v_block := public.stage_block(v_room, v_participant_id, p_stage_id);
  if v_block is not null then return jsonb_build_object('ok', false, 'message', v_block); end if;
  select stage into v_stage from jsonb_array_elements(v_room.blueprint_snapshot->'stages') stage where stage->>'id' = p_stage_id;
  v_mode := coalesce(v_stage->>'arrivalMode', 'SELF_CONFIRM');
  if v_mode = 'QR_CODE' then
    if coalesce(p_qr_token, '') = '' or btrim(coalesce(p_qr_token, '')) <> coalesce(v_stage->>'arrivalToken', '') then
      return jsonb_build_object('ok', false, 'message', 'QR Code 不符合本關卡，請確認現場海報標示');
    end if;
  elsif v_mode = 'LOCATION_CODE' then
    if public.normalize_answer_text(p_location_code, coalesce(v_stage->'matchOptions', '{}'::jsonb))
       <> public.normalize_answer_text(v_stage->>'arrivalCode', coalesce(v_stage->'matchOptions', '{}'::jsonb)) then
      return jsonb_build_object('ok', false, 'message', '地點暗號不正確，請再查看現場線索');
    end if;
  end if;

  select * into v_prog from public.stage_progress
  where room_id = p_room_id and participant_id = v_participant_id and stage_id = p_stage_id for update;

  if not found then
    insert into public.stage_progress (id, room_id, participant_id, stage_id, status, started_navigating_at, arrived_at)
    values ('pr_' || public.gen_safe_code(10), p_room_id, v_participant_id, p_stage_id, 'SOLVING', clock_timestamp(), clock_timestamp());
  elsif v_prog.status <> 'CLEARED' then
    update public.stage_progress
    set status = 'SOLVING', arrived_at = coalesce(arrived_at, clock_timestamp())
    where id = v_prog.id;
  end if;

  insert into public.event_logs (id, room_id, actor_type, actor_id, event_type, payload)
  values ('ev_' || public.gen_safe_code(10), p_room_id, 'PLAYER', v_player.id, 'ARRIVE', jsonb_build_object('stageId', p_stage_id));

  return jsonb_build_object('ok', true, 'message', '抵達驗證成功，題目已解鎖！');
end;
$$;

create or replace function public.rpc_unlock_hint(
  p_room_id text,
  p_session_token text,
  p_stage_id text,
  p_hint_id text,
  p_kind text default 'puzzle'
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_room public.room_sessions;
  v_player public.players;
  v_stage jsonb;
  v_hint jsonb;
  v_participant_id text;
  v_prog public.stage_progress;
  v_delay integer;
  v_wait integer;
  v_block text;
begin
  select * into strict v_room from public.room_sessions where id = p_room_id for share;
  select * into v_player from public.players where room_id = p_room_id and session_token = p_session_token and not is_kicked for update;
  if not found then raise exception '無效的玩家身分'; end if;
  v_participant_id := case when v_room.play_mode = 'TEAM' then v_player.team_id else v_player.id end;
  v_block := public.stage_block(v_room, v_participant_id, p_stage_id);
  if v_block is not null then return jsonb_build_object('ok', false, 'message', v_block); end if;
  select stage into v_stage from jsonb_array_elements(v_room.blueprint_snapshot->'stages') stage where stage->>'id' = p_stage_id;
  select * into v_prog from public.stage_progress
  where room_id = p_room_id and participant_id = v_participant_id and stage_id = p_stage_id for update;
  if not found or (v_prog.status <> 'SOLVING' and not (p_kind = 'route' and v_prog.status = 'NAVIGATING')) then
    return jsonb_build_object('ok', false, 'message', '目前無法開啟此提示。');
  end if;
  if p_kind = 'route' and not exists (select from jsonb_array_elements(v_stage->'routeHints') hint where hint->>'id' = p_hint_id) then
    return jsonb_build_object('ok', false, 'message', '找不到提示');
  end if;

  if p_kind = 'route' then
    if not (coalesce(v_prog.unlocked_route_hint_ids, '[]'::jsonb) ? p_hint_id) then
      update public.stage_progress
      set unlocked_route_hint_ids = coalesce(unlocked_route_hint_ids, '[]'::jsonb) || jsonb_build_array(p_hint_id)
      where id = v_prog.id;
    end if;
    return jsonb_build_object('ok', true, 'message', '已開啟地點提示');
  end if;

  if coalesce(v_prog.unlocked_hint_ids, '[]'::jsonb) ? p_hint_id then
    return jsonb_build_object('ok', true, 'message', '此提示已開啟');
  end if;

  select h into v_hint from jsonb_array_elements(coalesce(v_stage->'puzzleHints', '[]'::jsonb)) h where h->>'id' = p_hint_id limit 1;
  if v_hint is null then return jsonb_build_object('ok', false, 'message', '找不到提示'); end if;

  v_delay := coalesce((v_hint->>'unlockDelaySec')::integer, 0);
  if v_prog.arrived_at is not null and v_delay > 0 then
    v_wait := ceil(extract(epoch from (v_prog.arrived_at + make_interval(secs => v_delay) - clock_timestamp())))::integer;
    if v_wait > 0 then
      return jsonb_build_object('ok', false, 'message', '尚需等待 ' || v_wait || ' 秒才能解鎖此提示');
    end if;
  end if;

  update public.stage_progress
  set unlocked_hint_ids = coalesce(unlocked_hint_ids, '[]'::jsonb) || jsonb_build_array(p_hint_id)
  where id = v_prog.id;

  insert into public.event_logs (id, room_id, actor_type, actor_id, event_type, payload)
  values ('ev_' || public.gen_safe_code(10), p_room_id, 'PLAYER', v_player.id, 'HINT_OPEN', jsonb_build_object('stageId', p_stage_id, 'hintId', p_hint_id));

  return jsonb_build_object('ok', true, 'message', '提示已解鎖！');
end;
$$;

create or replace function public.rpc_submit_answer(
  p_room_id text,
  p_session_token text,
  p_stage_id text,
  p_submitted jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_room public.room_sessions;
  v_player public.players;
  v_stage jsonb;
  v_participant_id text;
  v_prog public.stage_progress;
  v_opts jsonb;
  v_qtype text;
  v_ok boolean := false;
  v_sub_norm text;
  v_expected text;
  v_ac jsonb;
  v_threshold integer;
  v_cd_base integer;
  v_cd_prog boolean;
  v_cd_sec integer := 0;
  v_cd_until timestamptz := null;
  v_rem integer;
  v_first_blood boolean := false;
  v_earned integer := 0;
  v_cleared_now integer := 0;
  v_total_req integer := 0;
  v_block text;
begin
  select * into strict v_room from public.room_sessions where id = p_room_id for share;
  select * into v_player from public.players where room_id = p_room_id and session_token = p_session_token and not is_kicked for update;
  if not found then raise exception '無效的玩家身分'; end if;
  v_participant_id := case when v_room.play_mode = 'TEAM' then v_player.team_id else v_player.id end;
  v_block := public.stage_block(v_room, v_participant_id, p_stage_id);
  if v_block is not null then return jsonb_build_object('correct', false, 'cooldownUntil', null, 'remainingAttemptsBeforeCooldown', 0, 'message', v_block); end if;
  select stage into v_stage from jsonb_array_elements(v_room.blueprint_snapshot->'stages') stage where stage->>'id' = p_stage_id;
  select * into v_prog from public.stage_progress
  where room_id = p_room_id and participant_id = v_participant_id and stage_id = p_stage_id for update;

  if not found or v_prog.status in ('LOCKED', 'AVAILABLE', 'NAVIGATING') then
    return jsonb_build_object('correct', false, 'cooldownUntil', null, 'remainingAttemptsBeforeCooldown', 0, 'message', '請先完成抵達驗證再作答。');
  end if;
  if v_prog.status = 'CLEARED' then
    return jsonb_build_object('correct', true, 'alreadyCleared', true, 'cooldownUntil', null, 'remainingAttemptsBeforeCooldown', 0, 'earnedScore', v_prog.earned_score, 'message', '本關已經通關！');
  end if;
  if v_prog.cooldown_until is not null and v_prog.cooldown_until > clock_timestamp() then
    return jsonb_build_object('correct', false, 'cooldownUntil', v_prog.cooldown_until, 'remainingAttemptsBeforeCooldown', 0, 'message', '答錯冷卻中，請稍候再試。');
  end if;

  v_opts := coalesce(v_stage->'matchOptions', '{}'::jsonb);
  v_qtype := coalesce(v_stage->>'questionType', 'PASSWORD');

  if v_qtype = 'MULTI_CHOICE' then
    select coalesce((
      select array_agg(public.normalize_answer_text(x, v_opts) order by public.normalize_answer_text(x, v_opts))
      from jsonb_array_elements_text(coalesce(p_submitted, '[]'::jsonb)) x
      where public.normalize_answer_text(x, v_opts) <> ''
    ), array[]::text[]) = coalesce((
      select array_agg(public.normalize_answer_text(y, v_opts) order by public.normalize_answer_text(y, v_opts))
      from jsonb_array_elements_text(coalesce(v_stage->'acceptedAnswers', '[]'::jsonb)) y
      where public.normalize_answer_text(y, v_opts) <> ''
    ), array[]::text[]) into v_ok;
  else
    v_sub_norm := public.normalize_answer_text(coalesce(p_submitted->>0, ''), v_opts);
    if v_sub_norm <> '' then
      for v_expected in select jsonb_array_elements_text(coalesce(v_stage->'acceptedAnswers', '[]'::jsonb))
      loop
        if public.normalize_answer_text(v_expected, v_opts) = v_sub_norm then
          v_ok := true;
          exit;
        end if;
      end loop;
    end if;
  end if;

  v_ac := coalesce(v_room.blueprint_snapshot->'antiCheatConfig', '{}'::jsonb);
  v_threshold := coalesce((v_ac->>'cooldownThreshold')::integer, 3);
  v_cd_base := coalesce((v_ac->>'cooldownSeconds')::integer, 20);
  v_cd_prog := coalesce((v_ac->>'progressiveCooldown')::boolean, true);

  if not v_ok then
    v_prog.wrong_attempts := v_prog.wrong_attempts + 1;
    v_prog.consecutive_wrong := v_prog.consecutive_wrong + 1;
    if v_prog.consecutive_wrong >= v_threshold then
      if v_cd_prog then
        v_cd_sec := least(180, (v_cd_base * power(2, greatest(0, (v_prog.consecutive_wrong / v_threshold) - 1)))::integer);
      else
        v_cd_sec := v_cd_base;
      end if;
      v_cd_until := clock_timestamp() + make_interval(secs => v_cd_sec);
    end if;
    v_rem := case when v_cd_sec > 0 then 0 else greatest(0, v_threshold - (v_prog.consecutive_wrong % v_threshold)) end;

    update public.stage_progress
    set wrong_attempts = v_prog.wrong_attempts,
        consecutive_wrong = v_prog.consecutive_wrong,
        cooldown_until = v_cd_until
    where id = v_prog.id;

    insert into public.event_logs (id, room_id, actor_type, actor_id, event_type, payload)
    values ('ev_' || public.gen_safe_code(10), p_room_id, 'PLAYER', v_player.id, 'ANSWER_WRONG', jsonb_build_object('stageId', p_stage_id, 'wrongAttempts', v_prog.wrong_attempts));

    return jsonb_build_object(
      'correct', false,
      'cooldownUntil', v_cd_until,
      'remainingAttemptsBeforeCooldown', v_rem,
      'message', case when v_cd_sec > 0 then '答案不正確，已啟動 ' || v_cd_sec || ' 秒冷卻保護。' else '答案不正確，再試試看（再錯 ' || v_rem || ' 次將冷卻）。' end
    );
  end if;

  v_prog := public.finish_stage(v_room, v_stage, v_prog, v_player.id);
  v_first_blood := v_prog.is_first_blood;
  v_earned := v_prog.earned_score;

  v_total_req := jsonb_array_length(coalesce(v_room.blueprint_snapshot->'stages', '[]'::jsonb));
  select count(*) into v_cleared_now from public.stage_progress
  where room_id = p_room_id and participant_id = v_participant_id and status = 'CLEARED';

  insert into public.event_logs (id, room_id, actor_type, actor_id, event_type, payload)
  values ('ev_' || public.gen_safe_code(10), p_room_id, 'PLAYER', v_player.id, 'ANSWER_CORRECT', jsonb_build_object('stageId', p_stage_id, 'earnedScore', v_earned, 'isFirstBlood', v_first_blood));

  return jsonb_build_object(
    'correct', true,
    'cooldownUntil', null,
    'remainingAttemptsBeforeCooldown', v_threshold,
    'earnedScore', v_earned,
    'isFirstBlood', v_first_blood,
    'isRoomCompleted', v_total_req > 0 and v_cleared_now >= v_total_req,
    'message', (case when v_first_blood then '首殺通關！' else '答對了！' end) || '本關 ' || v_earned || ' 分！'
  );
end;
$$;
