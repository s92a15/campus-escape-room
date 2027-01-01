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
  v_name text := regexp_replace(coalesce(p_display_name, ''), '^[[:space:]　]+|[[:space:]　]+$', '', 'g');
begin
  select * into v_room from public.room_sessions where upper(room_code) = upper(btrim(p_room_code)) for update;
  if not found then raise exception '找不到此房間代碼'; end if;
  if v_room.status in ('ENDED', 'ARCHIVED') then raise exception '此場次已結束'; end if;
  if v_room.status <> 'WAITING' and not v_room.allow_late_join then raise exception '本場次已開賽，不開放遲到加入'; end if;
  if v_name = '' then raise exception '請輸入你的冒險暱稱。'; end if;
  if char_length(v_name) > 20 then raise exception '冒險暱稱最多 20 個字。'; end if;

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

  insert into public.players (id, room_id, team_id, display_name, session_token)
  values (v_player_id, v_room.id, v_team_id, v_name, v_token);

  insert into public.event_logs (id, room_id, actor_type, actor_id, event_type, payload)
  values ('ev_' || public.gen_safe_code(10), v_room.id, 'PLAYER', v_player_id, 'JOIN', jsonb_build_object('displayName', v_name));

  return jsonb_build_object('roomId', v_room.id, 'playerId', v_player_id, 'sessionToken', v_token);
end;
$$;

create or replace function public.rpc_peek_room_info(p_room_code text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_room public.room_sessions;
  v_teams jsonb;
begin
  select * into v_room from public.room_sessions where upper(room_code) = upper(btrim(p_room_code));
  if not found then return null; end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', t.id,
    'name', t.name,
    'memberCount', (select count(*) from public.players p where p.team_id = t.id and not p.is_kicked)
  ) order by t.created_at), '[]'::jsonb)
  into v_teams
  from public.teams t
  where t.room_id = v_room.id;

  return jsonb_build_object(
    'roomCode', v_room.room_code,
    'title', v_room.blueprint_snapshot->>'title',
    'themeId', coalesce(v_room.blueprint_snapshot->>'themeId', 'campus'),
    'playMode', v_room.play_mode,
    'teamRule', v_room.team_rule,
    'roomId', v_room.id,
    'players', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'displayName', display_name) order by display_name)
      from public.players where room_id = v_room.id and not is_kicked and v_room.status not in ('ENDED', 'ARCHIVED')), '[]'::jsonb),
    'allowLateJoin', v_room.allow_late_join,
    'status', v_room.status,
    'teams', v_teams
  );
end;
$$;

create or replace function public.rpc_get_player_state(p_room_id text, p_session_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_room public.room_sessions;
  v_player public.players;
  v_team public.teams;
  v_participant_id text;
  v_blueprint jsonb;
  v_scoring jsonb;
  v_total integer;
  v_board jsonb;
  v_self jsonb;
  v_teams jsonb;
  v_broadcasts jsonb;
  v_stages jsonb := '[]'::jsonb;
  v_stage jsonb;
  v_progress public.stage_progress;
  v_can_navigate boolean;
  v_can_solve boolean;
  v_slots integer;
  v_max_length integer;
  v_route_hints jsonb;
  v_puzzle_hints jsonb;
begin
  select * into v_player from public.players
  where room_id = p_room_id and session_token = p_session_token and not is_kicked;
  if not found then return null; end if;

  select * into v_room from public.room_sessions where id = p_room_id;
  if not found then return null; end if;
  update public.players set last_seen_at = now() where id = v_player.id;
  if v_room.play_mode = 'TEAM' then
    select * into v_team from public.teams where room_id = p_room_id and id = v_player.team_id;
  end if;
  v_participant_id := coalesce(v_team.id, v_player.id);
  v_blueprint := v_room.blueprint_snapshot;
  v_total := coalesce(jsonb_array_length(v_blueprint->'stages'), 0);
  v_scoring := jsonb_build_object(
    'defaultBaseScore', 100, 'defaultFirstBloodBonus', 20, 'completionBonus', 0,
    'minStageScore', 0, 'wrongAnswerPenalty', 5, 'freeWrongAttempts', 2
  ) || coalesce(v_blueprint->'scoringConfig', '{}'::jsonb);

  v_board := public.room_leaderboard(v_room);
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', team.id, 'name', team.name, 'memberCount', (select count(*) from public.players member
      where member.room_id = p_room_id and member.team_id = team.id and not member.is_kicked)
  ) order by team.created_at, team.id), '[]'::jsonb) into v_teams from public.teams team where team.room_id = p_room_id;

  select entry into v_self from jsonb_array_elements(v_board) entry
  where entry->>'participantId' = v_participant_id;

  for v_stage in select stage from jsonb_array_elements(v_blueprint->'stages') stage
                 order by (stage->>'orderIndex')::integer
  loop
    select * into v_progress from public.stage_progress
    where room_id = p_room_id and participant_id = v_participant_id and stage_id = v_stage->>'id';
    v_can_navigate := v_progress.status in ('NAVIGATING', 'SOLVING', 'CLEARED');
    v_can_solve := v_progress.status in ('SOLVING', 'CLEARED');
    v_slots := greatest(1, least(24, coalesce(nullif((v_stage->>'answerSlotCountOverride')::integer, 0),
      char_length(regexp_replace(coalesce(v_stage->'acceptedAnswers'->>0, '1234'), '\s+', '', 'g')))));
    select max(char_length(regexp_replace(answer, '\s+', '', 'g'))) into v_max_length
    from jsonb_array_elements_text(v_stage->'acceptedAnswers') answer;

    select coalesce(jsonb_agg(jsonb_build_object(
      'id', hint->>'id', 'penaltyPoints', coalesce((hint->>'penaltyPoints')::integer, 0),
      'unlocked', coalesce(v_progress.unlocked_route_hint_ids ? (hint->>'id'), false),
      'content', case when v_progress.unlocked_route_hint_ids ? (hint->>'id') then hint->>'content' end
    )), '[]'::jsonb) into v_route_hints from jsonb_array_elements(v_stage->'routeHints') hint;

    select coalesce(jsonb_agg(jsonb_build_object(
      'id', hint->>'id', 'title', coalesce(hint->>'title', ''), 'orderIndex', coalesce((hint->>'orderIndex')::integer, 0),
      'penaltyPoints', coalesce((hint->>'penaltyPoints')::integer, 0),
      'unlockDelaySec', coalesce((hint->>'unlockDelaySec')::integer, 0),
      'unlocked', coalesce(v_progress.unlocked_hint_ids ? (hint->>'id'), false),
      'content', case when v_progress.unlocked_hint_ids ? (hint->>'id') then hint->>'content' end,
      'imageUrl', case when v_progress.unlocked_hint_ids ? (hint->>'id') then hint->>'imageUrl' end
    ) order by (hint->>'orderIndex')::integer), '[]'::jsonb)
    into v_puzzle_hints from jsonb_array_elements(v_stage->'puzzleHints') hint;

    v_stages := v_stages || jsonb_build_object(
      'id', v_stage->>'id', 'orderIndex', coalesce((v_stage->>'orderIndex')::integer, 0),
      'isFinalStage', coalesce((v_stage->>'isFinalStage')::boolean, false),
      'title', coalesce(v_stage->>'title', ''), 'badgeConfig', v_stage->'badgeConfig',
      'status', case when v_progress.status in ('NAVIGATING', 'SOLVING', 'CLEARED') then v_progress.status
        when public.stage_available(v_room, v_participant_id, v_stage) then 'AVAILABLE' else 'LOCKED' end,
      'isRecommendedStart', v_team.id is not null and coalesce((case when v_blueprint->>'orderMode' = 'SEQUENTIAL'
        then public.recommended_start(v_blueprint, 0) else v_team.recommended_start_stage_id end) = (v_stage->>'id'), false)
                            and coalesce((v_self->>'clearedCount')::integer, 0) = 0,
      'arrivalMode', v_stage->>'arrivalMode', 'arrivalInputMode', coalesce(v_stage->>'arrivalInputMode', 'BOXED'),
      'arrivalSlotCount', case when v_stage->>'arrivalMode' = 'LOCATION_CODE'
        then char_length(regexp_replace(coalesce(v_stage->>'arrivalCode', ''), '\s+', '', 'g')) end,
      'routeRiddle', case when v_can_navigate then v_stage->>'routeRiddle' end,
      'routeRiddleImageUrl', case when v_can_navigate then v_stage->>'routeRiddleImageUrl' end,
      'routeHints', v_route_hints,
      'questionContent', case when v_can_solve then v_stage->>'questionContent' end,
      'mediaAttachments', case when v_can_solve then coalesce(v_stage->'mediaAttachments', '[]'::jsonb) else '[]'::jsonb end,
      'questionType', coalesce(v_stage->>'questionType', 'PASSWORD'),
      'choices', case when v_can_solve then coalesce(v_stage->'choices', '[]'::jsonb) else '[]'::jsonb end,
      'answerInputMode', coalesce(v_stage->>'answerInputMode', 'BOXED'),
      'answerSlotCount', v_slots, 'allowAnswerOverflow', coalesce(v_max_length > v_slots, false),
      'puzzleHints', v_puzzle_hints, 'baseScore', coalesce((v_stage->>'baseScore')::integer, 100),
      'firstBloodBonus', coalesce((v_stage->>'firstBloodBonus')::integer, 0),
      'wrongAttempts', coalesce(v_progress.wrong_attempts, 0), 'consecutiveWrong', coalesce(v_progress.consecutive_wrong, 0),
      'cooldownUntil', v_progress.cooldown_until, 'arrivedAt', v_progress.arrived_at, 'clearedAt', v_progress.cleared_at,
      'earnedScore', coalesce(v_progress.earned_score, 0), 'isFirstBlood', coalesce(v_progress.is_first_blood, false),
      'explanation', case when v_progress.status = 'CLEARED' then v_stage->>'explanation' end,
      'storyFragment', case when v_progress.status = 'CLEARED' then v_stage->>'storyFragment' end
    );
  end loop;

  select coalesce(jsonb_agg(to_jsonb(message) order by message."createdAt" desc, message.id), '[]'::jsonb)
  into v_broadcasts from (
    select id, room_id as "roomId", content, created_at as "createdAt" from public.broadcasts
    where room_id = p_room_id order by created_at desc, id limit 20
  ) message;

  return jsonb_build_object(
    'serverNowMs', floor(extract(epoch from clock_timestamp()) * 1000),
    'room', jsonb_build_object(
      'id', v_room.id, 'roomCode', v_room.room_code, 'title', coalesce(v_blueprint->>'title', ''),
      'themeId', coalesce(v_blueprint->>'themeId', 'campus'), 'styleAnchor', coalesce(v_blueprint->>'styleAnchor', ''),
      'introTitle', coalesce(v_blueprint->>'introTitle', ''), 'introContent', coalesce(v_blueprint->>'introContent', ''),
      'outroSuccessContent', coalesce(v_blueprint->>'outroSuccessContent', ''),
      'outroTimeoutContent', coalesce(v_blueprint->>'outroTimeoutContent', ''),
      'playMode', v_room.play_mode, 'teamRule', v_room.team_rule, 'allowSplitTeam', v_room.allow_split_team,
      'orderMode', coalesce(v_blueprint->>'orderMode', 'FREE'),
      'hasFinalStage', coalesce((v_blueprint->>'hasFinalStage')::boolean, false),
      'status', v_room.status, 'timeLimitSec', v_room.time_limit_sec, 'startedAt', v_room.started_at,
      'pausedAt', v_room.paused_at, 'totalPausedMs', v_room.total_paused_ms, 'endedAt', v_room.ended_at,
      'scoringConfig', v_scoring,
      'antiCheatConfig', jsonb_build_object(
        'cooldownThreshold', 3, 'cooldownSeconds', 20, 'progressiveCooldown', true, 'stuckAlertMinutes', 8
      ) || coalesce(v_blueprint->'antiCheatConfig', '{}'::jsonb)
    ),
    'player', jsonb_build_object(
      'id', v_player.id, 'displayName', v_player.display_name,
      'teamId', v_team.id, 'teamName', v_team.name,
      'teamMembers', coalesce(v_self->'memberNames', jsonb_build_array(v_player.display_name))
    ),
    'participantId', v_participant_id, 'stages', v_stages,
    'totalScore', coalesce((v_self->>'totalScore')::bigint, 0),
    'clearedCount', coalesce((v_self->>'clearedCount')::integer, 0), 'totalRequired', v_total,
    'isCompleted', coalesce((v_self->>'isCompleted')::boolean, false),
    'broadcasts', v_broadcasts, 'leaderboard', v_board, 'teams', v_teams
  );
end;
$$;

create or replace function public.rpc_get_projector_state(p_room_code text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_room public.room_sessions;
  v_teams jsonb;
  v_players jsonb;
  v_progress jsonb;
  v_broadcasts jsonb;
begin
  select * into v_room from public.room_sessions where upper(room_code) = upper(btrim(p_room_code));
  if not found then return null; end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', id, 'roomId', room_id, 'name', name,
    'recommendedStartStageId', recommended_start_stage_id,
    'scoreAdjustment', score_adjustment, 'createdAt', created_at
  )), '[]'::jsonb) into v_teams
  from public.teams where room_id = v_room.id;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', id, 'roomId', room_id, 'teamId', team_id,
    'displayName', display_name,
    'isKicked', is_kicked, 'scoreAdjustment', score_adjustment, 'lastSeenAt', last_seen_at
  )), '[]'::jsonb) into v_players
  from public.players where room_id = v_room.id and not is_kicked;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', id, 'roomId', room_id, 'participantId', participant_id,
    'stageId', stage_id, 'status', status, 'clearedAt', cleared_at,
    'wrongAttempts', wrong_attempts, 'unlockedRouteHintIds', unlocked_route_hint_ids, 'clearedElapsedMs', cleared_elapsed_ms, 'unlockedHintIds', unlocked_hint_ids,
    'earnedScore', earned_score, 'isFirstBlood', is_first_blood
  )), '[]'::jsonb) into v_progress
  from public.stage_progress where room_id = v_room.id;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', id, 'roomId', room_id, 'content', content, 'createdAt', created_at
  ) order by created_at desc), '[]'::jsonb) into v_broadcasts
  from (select * from public.broadcasts where room_id = v_room.id order by created_at desc limit 10) b;

  return jsonb_build_object(
    'room', jsonb_build_object(
      'id', v_room.id,
      'roomCode', v_room.room_code,
      'blueprintId', v_room.blueprint_id,
      'blueprintSnapshot', jsonb_build_object(
        'title', v_room.blueprint_snapshot->>'title',
        'themeId', coalesce(v_room.blueprint_snapshot->>'themeId', 'campus'),
        'scoringConfig', v_room.blueprint_snapshot->'scoringConfig',
        'antiCheatConfig', v_room.blueprint_snapshot->'antiCheatConfig',
        'stages', coalesce((select jsonb_agg(jsonb_build_object('id', s->>'id', 'title', s->>'title', 'isFinalStage', coalesce((s->>'isFinalStage')::boolean, false))) from jsonb_array_elements(coalesce(v_room.blueprint_snapshot->'stages', '[]'::jsonb)) s), '[]'::jsonb)
      ),
      'hostId', v_room.host_id,
      'playMode', v_room.play_mode,
      'teamRule', v_room.team_rule,
      'allowSplitTeam', v_room.allow_split_team,
      'allowLateJoin', v_room.allow_late_join,
      'status', v_room.status,
      'timeLimitSec', v_room.time_limit_sec,
      'startedAt', v_room.started_at,
      'pausedAt', v_room.paused_at,
      'totalPausedMs', v_room.total_paused_ms,
      'endedAt', v_room.ended_at,
      'createdAt', v_room.created_at
    ),
    'teams', v_teams,
    'players', v_players,
    'progress', v_progress,
    'broadcasts', v_broadcasts,
    'eventLogs', '[]'::jsonb,
    'leaderboard', public.room_leaderboard(v_room)
  );
end;
$$;

create table public.room_resume_requests (
  player_id text primary key references public.players(id) on delete cascade,
  id uuid not null unique default gen_random_uuid(),
  receipt uuid not null unique default gen_random_uuid(),
  status text not null default 'pending' check (status in ('pending','approved','denied')),
  expires_at timestamptz not null default (now() + interval '5 minutes')
);
alter table public.room_resume_requests enable row level security;
revoke all on public.room_resume_requests from public, anon, authenticated;

create function public.rpc_request_resume(p_room_code text, p_player_id text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_receipt uuid;
begin
  perform 1 from public.room_sessions room join public.players player on player.room_id = room.id
    where upper(room.room_code) = upper(btrim(p_room_code)) and room.status not in ('ENDED','ARCHIVED')
      and player.id = p_player_id and not player.is_kicked for share of room, player;
  if not found then raise exception '這位玩家已不在場內，請重新掃描房間 QR Code。'; end if;
  insert into public.room_resume_requests as current_request (player_id) values (p_player_id)
    on conflict (player_id) do update set id = excluded.id, receipt = excluded.receipt,
      expires_at = excluded.expires_at, status = 'pending'
      where current_request.expires_at <= now() or current_request.status = 'denied'
    returning receipt into v_receipt;
  if not found then raise exception '這個名字已有接續申請，請找主持人確認或 5 分鐘後再試。'; end if;
  return v_receipt;
end;
$$;

create function public.rpc_host_resume_requests(p_room_id text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', request.id, 'displayName', player.display_name)
    order by request.expires_at), '[]'::jsonb)
  from public.room_resume_requests request join public.players player on player.id = request.player_id
    join public.room_sessions room on room.id = player.room_id
  where room.id = p_room_id and room.host_id = auth.uid() and room.status not in ('ENDED','ARCHIVED')
    and not player.is_kicked and request.status = 'pending' and request.expires_at > now();
$$;

create function public.rpc_host_decide_resume(p_room_id text, p_request_id uuid, p_approve boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_player_id text;
begin
  select player.id into v_player_id from public.room_sessions room
    join public.players player on player.room_id = room.id
    join public.room_resume_requests request on request.player_id = player.id
    where room.id = p_room_id and room.host_id = auth.uid() and room.status not in ('ENDED','ARCHIVED')
      and not player.is_kicked and request.id = p_request_id for share of room for update of player;
  update public.room_resume_requests set status = case when p_approve then 'approved' else 'denied' end
    where player_id = v_player_id and id = p_request_id and status = 'pending' and expires_at > now();
  if not found then raise exception '申請已失效，請重新確認名單。'; end if;
  if p_approve then
    update public.players set session_token = 'tok_' || gen_random_uuid()::text,
      recovery_code = null, recovery_expires_at = null where id = v_player_id;
  end if;
end;
$$;

create function public.rpc_check_resume(p_receipt uuid, p_cancel boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_request public.room_resume_requests;
  v_player public.players;
begin
  select player.* into v_player from public.players player
    join public.room_sessions room on room.id = player.room_id
    join public.room_resume_requests request on request.player_id = player.id
    where request.receipt = p_receipt and not player.is_kicked and room.status not in ('ENDED','ARCHIVED')
    for share of room, player;
  if not found then return jsonb_build_object('status','expired'); end if;
  select * into v_request from public.room_resume_requests where receipt = p_receipt for update;
  if not found or v_request.expires_at <= now() then return jsonb_build_object('status','expired'); end if;
  if v_request.status = 'pending' and not p_cancel then return jsonb_build_object('status','pending'); end if;
  delete from public.room_resume_requests where receipt = p_receipt;
  if v_request.status <> 'approved' then return jsonb_build_object('status','denied'); end if;
  return jsonb_build_object('status','approved','session', jsonb_build_object(
    'roomId', v_player.room_id, 'playerId', v_player.id, 'sessionToken', v_player.session_token));
end;
$$;

revoke all on function public.rpc_host_resume_requests(text), public.rpc_host_decide_resume(text,uuid,boolean),
  public.rpc_request_resume(text,text), public.rpc_check_resume(uuid,boolean) from public, anon, authenticated;
grant execute on function public.rpc_host_resume_requests(text), public.rpc_host_decide_resume(text,uuid,boolean) to authenticated;
grant execute on function public.rpc_request_resume(text,text), public.rpc_check_resume(uuid,boolean) to anon, authenticated;
