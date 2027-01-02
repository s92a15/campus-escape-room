alter table public.stage_blueprints
  add column if not exists question_idea text,
  add column if not exists question_draft text;
alter table public.prop_assets add column if not exists is_design boolean;

create or replace function public.player_state_snapshot(p_room_id text, p_session_token text, p_known_revision text)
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
      'numericAnswer', coalesce(btrim(stage->'acceptedAnswers'->>0) ~ '^[0-9]+$', false),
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
