create index room_sessions_upper_code on public.room_sessions (upper(room_code));
create unique index players_active_room_name on public.players (room_id, lower(display_name)) where not is_kicked;
create index event_logs_room_recent on public.event_logs (room_id, created_at desc);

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
  v_room record;
  v_constraint text;
  v_team_id text := nullif(p_team_id, '');
  v_player_id text := 'pl_' || public.gen_safe_code(10);
  v_token text := 'tok_' || gen_random_uuid()::text;
  v_name text := regexp_replace(coalesce(p_display_name, ''), '^[[:space:]　]+|[[:space:]　]+$', '', 'g');
begin
  if coalesce(btrim(p_new_team_name), '') <> '' then
    select id, status, allow_late_join, play_mode, team_rule, blueprint_snapshot into v_room
    from public.room_sessions where upper(room_code) = upper(btrim(p_room_code)) for update;
  else
    select id, status, allow_late_join, play_mode, team_rule, null::jsonb as blueprint_snapshot into v_room
    from public.room_sessions where upper(room_code) = upper(btrim(p_room_code)) for share;
  end if;
  if not found then raise exception '找不到此房間代碼'; end if;
  if v_room.status in ('ENDED', 'ARCHIVED') then raise exception '此場次已結束'; end if;
  if v_room.status <> 'WAITING' and not v_room.allow_late_join then raise exception '本場次已開賽，不開放遲到加入'; end if;
  if v_name = '' then raise exception '請輸入你的冒險暱稱。'; end if;
  if char_length(v_name) > 20 then raise exception '冒險暱稱最多 20 個字。'; end if;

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
exception when unique_violation then
  get stacked diagnostics v_constraint = constraint_name;
  if v_constraint in ('players_active_room_name', 'players_room_id_display_name_key') then
    raise exception '此暱稱已被使用，請換一個名稱';
  end if;
  raise;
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
    'id', team.id, 'name', team.name, 'memberCount', coalesce(members.total, 0)
  ) order by team.created_at, team.id), '[]'::jsonb) into v_teams
  from public.teams team
  left join (
    select team_id, count(*) as total from public.players
    where room_id = v_room.id and not is_kicked group by team_id
  ) members on members.team_id = team.id
  where team.room_id = v_room.id;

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

create or replace function public.room_leaderboard(v_room public.room_sessions)
returns jsonb language plpgsql stable set search_path = '' as $$
declare
  p_room_id text := v_room.id;
  v_total integer := jsonb_array_length(v_room.blueprint_snapshot->'stages');
  v_scoring jsonb := '{"completionBonus":0}'::jsonb || coalesce(v_room.blueprint_snapshot->'scoringConfig', '{}'::jsonb);
  v_elapsed bigint := public.game_elapsed_ms(v_room, statement_timestamp());
  v_board jsonb;
begin
  with team_members as (
    select team.id, team.name, team.created_at, team.score_adjustment,
      coalesce(jsonb_agg(member.display_name order by member.id) filter (where member.id is not null), '[]'::jsonb) as members
    from public.teams team
    left join public.players member on member.team_id = team.id and member.room_id = p_room_id and not member.is_kicked
    where team.room_id = p_room_id
    group by team.id
  ), participants as (
    select id, name, members, score_adjustment from team_members where v_room.play_mode = 'TEAM'
    union all
    select id, display_name, jsonb_build_array(display_name), score_adjustment from public.players
    where room_id = p_room_id and not is_kicked and v_room.play_mode = 'SOLO'
  ), stats as (
    select participant_id,
      count(*) filter (where status = 'CLEARED') as cleared,
      sum(earned_score) filter (where status = 'CLEARED') as earned,
      max(cleared_at) filter (where status = 'CLEARED') as last_clear, max(cleared_elapsed_ms) as frozen,
      sum(wrong_attempts) as wrongs, sum(jsonb_array_length(unlocked_hint_ids) + jsonb_array_length(unlocked_route_hint_ids)) as hints
    from public.stage_progress where room_id = p_room_id group by participant_id
  ), results as (
    select participant.*, stats.*, v_total > 0 and coalesce(stats.cleared, 0) >= v_total as completed
    from participants participant left join stats on stats.participant_id = participant.id
  ), scores as (
    select results.*,
      case when completed then (v_scoring->>'completionBonus')::integer else 0 end as bonus,
      case when completed then coalesce(frozen, public.game_elapsed_ms(v_room, last_clear))
           else v_elapsed end as elapsed
    from results
  ), board as (
    select id as "participantId", name, members as "memberNames", coalesce(cleared, 0) as "clearedCount",
      v_total as "totalRequired", completed as "isCompleted",
      coalesce(earned, 0) + score_adjustment + bonus as "totalScore", score_adjustment as "scoreAdjustment",
      bonus as "completionBonusEarned", elapsed as "effectiveElapsedMs", last_clear as "lastClearedAt",
      coalesce(wrongs, 0) as "totalWrongAttempts", coalesce(hints, 0) as "totalHintsUnlocked"
    from scores
  )
  select coalesce(jsonb_agg(to_jsonb(board) order by "isCompleted" desc, "clearedCount" desc,
           "totalScore" desc, "effectiveElapsedMs", "lastClearedAt", "participantId" collate "C"), '[]'::jsonb)
  into v_board from board;
  return v_board;
end;
$$;

create function public.player_state_snapshot(p_room_id text, p_session_token text, p_known_revision text)
returns jsonb language plpgsql stable set search_path = '' as $$
declare
  v_context record;
  v_room public.room_sessions;
  v_player public.players;
  v_team public.teams;
  v_participant_id text;
  v_blueprint jsonb;
  v_scoring jsonb;
  v_total integer;
  v_board jsonb;
  v_self jsonb;
  v_teams jsonb := '[]';
  v_broadcasts jsonb;
  v_stages jsonb;
  v_recommended text;
  v_names jsonb;
  v_revision text;
  v_now bigint := floor(extract(epoch from statement_timestamp()) * 1000);
begin
  select player as member, room as session, room.xmin as room_xmin, room.ctid as room_ctid
  into v_context from public.players player join public.room_sessions room on room.id = player.room_id
  where player.room_id = p_room_id and player.session_token = p_session_token and not player.is_kicked;
  if not found then return null; end if;
  v_player := v_context.member;
  v_room := v_context.session;

  select jsonb_agg(display_name order by id), md5(row(
    p_room_id, v_player.id, v_context.room_xmin, v_context.room_ctid,
    array_agg(row(id, display_name, team_id, score_adjustment)::text order by id),
    (select array_agg(row(xmin, ctid)::text order by ctid) from public.teams where room_id = p_room_id),
    (select array_agg(row(xmin, ctid)::text order by ctid) from public.stage_progress where room_id = p_room_id),
    (select array_agg(stage_id order by stage_id) from public.stage_first_clears where room_id = p_room_id),
    (select array_agg(row(message.version_id, message.location_id)::text order by message.location_id)
     from (select xmin as version_id, ctid as location_id from public.broadcasts where room_id = p_room_id
           order by created_at desc, id limit 20) message)
  )::text) into v_names, v_revision
  from public.players where room_id = p_room_id and not is_kicked;

  if p_known_revision = v_revision then
    return jsonb_build_object('unchanged', true, 'revision', v_revision, 'serverNowMs', v_now,
      'effectiveElapsedMs', public.game_elapsed_ms(v_room, statement_timestamp()));
  end if;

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
  select entry into v_self from jsonb_array_elements(v_board) entry
  where entry->>'participantId' = v_participant_id;

  if v_room.play_mode = 'TEAM' then
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', team.id, 'name', team.name, 'memberCount', jsonb_array_length(entry->'memberNames')
    ) order by team.created_at, team.id), '[]'::jsonb) into v_teams
    from public.teams team join jsonb_array_elements(v_board) entry on entry->>'participantId' = team.id
    where team.room_id = p_room_id;
    if v_team.id is not null and coalesce((v_self->>'clearedCount')::integer, 0) = 0 then
      v_recommended := case when v_blueprint->>'orderMode' = 'SEQUENTIAL'
        then public.recommended_start(v_blueprint, 0) else v_team.recommended_start_stage_id end;
    end if;
  end if;

  with entries as (
    select stage, (stage->>'orderIndex')::integer as stage_order,
      coalesce((stage->>'isFinalStage')::boolean, false) as is_final,
      progress, first_clear.stage_id is null as first_available,
      progress.status in ('NAVIGATING', 'SOLVING', 'CLEARED') as can_navigate,
      progress.status in ('SOLVING', 'CLEARED') as can_solve,
      greatest(1, least(24, coalesce(nullif((stage->>'answerSlotCountOverride')::integer, 0),
        char_length(regexp_replace(coalesce(stage->'acceptedAnswers'->>0, '1234'), '\s+', '', 'g'))))) as slots
    from jsonb_array_elements(v_blueprint->'stages') as stages(stage)
    left join public.stage_progress progress on progress.room_id = p_room_id
      and progress.participant_id = v_participant_id and progress.stage_id = stage->>'id'
    left join public.stage_first_clears first_clear on first_clear.room_id = p_room_id and first_clear.stage_id = stage->>'id'
  ), views as (
    select entries.*,
      bool_or(not is_final and (progress).status is distinct from 'CLEARED') over () as unfinished,
      min(stage_order) filter (where not is_final and (progress).status is distinct from 'CLEARED') over () as first_unfinished,
      (select coalesce(jsonb_agg(jsonb_build_object(
        'id', hint->>'id', 'penaltyPoints', coalesce((hint->>'penaltyPoints')::integer, 0),
        'unlocked', coalesce((progress).unlocked_route_hint_ids ? (hint->>'id'), false),
        'content', case when (progress).unlocked_route_hint_ids ? (hint->>'id') then hint->>'content' end
      )), '[]'::jsonb) from jsonb_array_elements(stage->'routeHints') hint) as route_hints,

      (select coalesce(jsonb_agg(jsonb_build_object(
        'id', hint->>'id', 'title', coalesce(hint->>'title', ''), 'orderIndex', coalesce((hint->>'orderIndex')::integer, 0),
        'penaltyPoints', coalesce((hint->>'penaltyPoints')::integer, 0),
        'unlockDelaySec', coalesce((hint->>'unlockDelaySec')::integer, 0),
        'unlocked', coalesce((progress).unlocked_hint_ids ? (hint->>'id'), false),
        'content', case when (progress).unlocked_hint_ids ? (hint->>'id') then hint->>'content' end,
        'imageUrl', case when (progress).unlocked_hint_ids ? (hint->>'id') then hint->>'imageUrl' end
    ) order by (hint->>'orderIndex')::integer), '[]'::jsonb)
      from jsonb_array_elements(stage->'puzzleHints') hint) as puzzle_hints
    from entries
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', stage->>'id', 'orderIndex', coalesce((stage->>'orderIndex')::integer, 0),
      'isFinalStage', coalesce((stage->>'isFinalStage')::boolean, false),
      'title', coalesce(stage->>'title', ''), 'badgeConfig', stage->'badgeConfig',
      'status', case
        when can_navigate then (progress).status
        when is_final and unfinished then 'LOCKED'
        when not is_final and v_blueprint->>'orderMode' = 'SEQUENTIAL' and first_unfinished < stage_order then 'LOCKED'
        else 'AVAILABLE' end,
      'isRecommendedStart', coalesce(v_recommended = stage->>'id', false),
      'locationNote', coalesce(stage->>'locationNote', ''), 'firstClearAvailable', first_available,
      'helpRequested', coalesce((progress).status = 'NAVIGATING' and (progress).help_requested, false),
      'arrivalMode', stage->>'arrivalMode', 'arrivalInputMode', coalesce(stage->>'arrivalInputMode', 'BOXED'),
      'arrivalSlotCount', case when stage->>'arrivalMode' = 'LOCATION_CODE'
        then char_length(regexp_replace(coalesce(stage->>'arrivalCode', ''), '\s+', '', 'g')) end,
      'routeRiddle', case when can_navigate then stage->>'routeRiddle' end,
      'routeRiddleImageUrl', case when can_navigate then stage->>'routeRiddleImageUrl' end,
      'routeHints', route_hints,
      'questionContent', case when can_solve then stage->>'questionContent' end,
      'mediaAttachments', case when can_solve then coalesce(stage->'mediaAttachments', '[]'::jsonb) else '[]'::jsonb end,
      'questionType', coalesce(stage->>'questionType', 'PASSWORD'),
      'choices', case when can_solve then coalesce(stage->'choices', '[]'::jsonb) else '[]'::jsonb end,
      'answerInputMode', coalesce(stage->>'answerInputMode', 'BOXED'),
      'answerSlotCount', slots, 'allowAnswerOverflow', exists (
        select from jsonb_array_elements_text(stage->'acceptedAnswers') answer
        where char_length(regexp_replace(answer, '\s+', '', 'g')) > slots
      ),
      'puzzleHints', puzzle_hints, 'baseScore', coalesce((stage->>'baseScore')::integer, 100),
      'firstBloodBonus', coalesce((stage->>'firstBloodBonus')::integer, 0),
      'wrongAttempts', coalesce((progress).wrong_attempts, 0), 'consecutiveWrong', coalesce((progress).consecutive_wrong, 0),
      'cooldownUntil', (progress).cooldown_until, 'arrivedAt', (progress).arrived_at, 'clearedAt', (progress).cleared_at,
      'earnedScore', coalesce((progress).earned_score, 0), 'isFirstBlood', coalesce((progress).is_first_blood, false),
      'explanation', case when (progress).status = 'CLEARED' then stage->>'explanation' end,
      'storyFragment', case when (progress).status = 'CLEARED' then stage->>'storyFragment' end
    ) order by stage_order), '[]'::jsonb) into v_stages from views;

  select coalesce(jsonb_agg(to_jsonb(message) order by message."createdAt" desc, message.id), '[]'::jsonb)
  into v_broadcasts from (
    select id, room_id as "roomId", content, created_at as "createdAt" from public.broadcasts
    where room_id = p_room_id order by created_at desc, id limit 20
  ) message;

  return jsonb_build_object(
    'serverNowMs', v_now, 'revision', v_revision, 'joinedNames', v_names,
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

revoke all on function public.player_state_snapshot(text, text, text) from public, anon, authenticated;

create function public.rpc_get_player_state(p_room_id text, p_session_token text, p_known_revision text)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  update public.players set last_seen_at = statement_timestamp()
  where id = (
    select id from public.players where room_id = p_room_id and session_token = p_session_token and not is_kicked
      and last_seen_at < statement_timestamp() - interval '20 seconds' for no key update skip locked
  );
  return public.player_state_snapshot(p_room_id, p_session_token, p_known_revision);
end;
$$;

create or replace function public.rpc_get_player_state(p_room_id text, p_session_token text)
returns jsonb language sql security definer set search_path = '' as $$
  select public.rpc_get_player_state(p_room_id, p_session_token, null::text);
$$;

revoke all on function public.rpc_get_player_state(text, text, text) from public;
grant execute on function public.rpc_get_player_state(text, text, text) to anon, authenticated;
drop function public.player_state_snapshot(text, text);
notify pgrst, 'reload schema';
