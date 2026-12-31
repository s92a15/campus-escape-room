create function public.room_leaderboard(v_room public.room_sessions)
returns jsonb language plpgsql stable set search_path = '' as $$
declare
  p_room_id text := v_room.id;
  v_total integer := jsonb_array_length(v_room.blueprint_snapshot->'stages');
  v_scoring jsonb := '{"completionBonus":0}'::jsonb || coalesce(v_room.blueprint_snapshot->'scoringConfig', '{}'::jsonb);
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
           else public.game_elapsed_ms(v_room, statement_timestamp()) end as elapsed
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
revoke all on function public.room_leaderboard(public.room_sessions) from public, anon, authenticated;

create function public.rpc_host_leaderboard(p_room_id text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_room public.room_sessions;
begin
  select * into strict v_room from public.room_sessions where id = p_room_id and host_id = auth.uid();
  return public.room_leaderboard(v_room);
end;
$$;
revoke all on function public.rpc_host_leaderboard(text) from public, anon;
grant execute on function public.rpc_host_leaderboard(text) to authenticated;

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
      'id', v_player.id, 'displayName', v_player.display_name, 'studentMeta', v_player.student_meta,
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
    'displayName', display_name, 'studentMeta', student_meta,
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
      'requireClassSeat', v_room.require_class_seat,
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
