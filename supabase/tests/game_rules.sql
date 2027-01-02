begin;

update public.host_registration set is_open = true;

do $$
declare
  v_host uuid := gen_random_uuid();
  v_room text := 'solo_' || v_host;
  v_team_room text := 'team_' || v_host;
  v_random_room text := 'random_' || v_host;
  v_first jsonb;
  v_second jsonb;
  v_token text;
  v_team text;
  v_state jsonb;
  v_board jsonb;
  v_receipt uuid;
  v_request uuid;
  v_rescue uuid;
  v_event jsonb;
  v_frozen bigint;
  v_before timestamptz;
  v_until timestamptz;
  v_blueprint jsonb := '{
    "title":"Clock", "outroTimeoutContent":"Time up", "scoringConfig":{"completionBonus":50},
    "stages":[{"id":"gate","orderIndex":0,"title":"Gate","arrivalMode":"SELF_CONFIRM",
      "badgeConfig":{"label":"Gate","iconName":"Star","color":"green"},
      "acceptedAnswers":["yes"],"baseScore":100,"firstBloodBonus":20,
      "routeHints":[{"id":"route","penaltyPoints":7}],
      "puzzleHints":[{"id":"hint","penaltyPoints":13}]}]
  }';
begin
  insert into auth.users (id, email) values (v_host, v_host || '@example.invalid');
  perform set_config('request.jwt.claim.sub', v_host::text, true);
  insert into public.room_sessions (id, room_code, host_id, play_mode, blueprint_snapshot, time_limit_sec)
    values (v_room, v_room, v_host, 'SOLO', v_blueprint, 60);
  update public.room_sessions set require_class_seat = true where id = v_room;
  begin
    perform public.rpc_join_room(v_room, repeat('名', 21));
    raise exception 'accepted long nickname';
  exception when raise_exception then
    if sqlerrm not like '%暱稱%' then raise; end if;
  end;
  v_first := public.rpc_join_room(v_room, ' A ');
  if not exists (select from public.players where room_id = v_room and display_name = 'A') then
    raise exception 'join fields not trimmed';
  end if;
  update public.room_sessions set require_class_seat = false where id = v_room;
  v_second := public.rpc_join_room(v_room, 'B');
  v_token := v_first->>'sessionToken';
  v_state := public.rpc_peek_room_info(v_room);
  if v_state#>>'{players,0,displayName}' is distinct from 'A' or v_state#>'{players,0}' ? 'sessionToken'
    then raise exception 'invalid public roster'; end if;
  v_receipt := public.rpc_request_resume(v_room, v_first->>'playerId');
  v_request := (public.rpc_host_resume_requests(v_room)#>>'{0,id}')::uuid;
  if v_request is null or public.rpc_check_resume(v_receipt)->>'status' is distinct from 'pending'
    then raise exception 'missing request'; end if;
  perform public.rpc_host_decide_resume(v_room, v_request, true);
  v_state := public.rpc_check_resume(v_receipt);
  if v_state->>'status' is distinct from 'approved' or v_state#>>'{session,playerId}' is distinct from v_first->>'playerId'
    or public.rpc_get_player_state(v_room, v_token) is not null
    or public.rpc_check_resume(v_receipt)->>'status' is distinct from 'expired'
    then raise exception 'invalid transfer'; end if;
  v_token := v_state#>>'{session,sessionToken}';
  begin
    perform public.rpc_host_rescue(v_room, v_first->>'playerId', 'gate', 'clear');
    raise exception 'waiting room rescue accepted';
  exception when raise_exception then
    if position('開賽' in sqlerrm) = 0 then raise; end if;
  end;
  begin
    perform public.rpc_host_adjust_score(v_room, v_first->>'playerId', 20);
    raise exception 'waiting room adjustment accepted';
  exception when raise_exception then
    if position('開賽' in sqlerrm) = 0 then raise; end if;
  end;
  perform public.rpc_host_room_clock(v_room, 'PLAYING');
  v_state := public.rpc_offline_kit(v_room, v_token);
  if v_state#>>'{0,answerDigests,0}' is distinct from encode(sha256(convert_to(v_room || ':gate:yes', 'UTF8')), 'hex')
    or (v_state->0) ?| array['acceptedAnswers','arrivalCode','arrivalToken']
    or public.rpc_offline_kit(v_room, v_first->>'sessionToken') is not null then raise exception 'invalid offline kit'; end if;
  perform public.rpc_select_stage(v_room, v_token, 'gate');
  perform public.rpc_verify_arrival(v_room, v_token, 'gate');
  update public.room_sessions set started_at = clock_timestamp() - interval '120 seconds' where id = v_room;
  if (public.rpc_verify_arrival(v_room, v_token, 'gate')->>'ok')::boolean is distinct from false
    or (public.rpc_unlock_hint(v_room, v_token, 'gate', 'hint')->>'ok')::boolean is distinct from false
    or (public.rpc_unlock_hint(v_room, v_token, 'gate', 'route', 'route')->>'ok')::boolean is distinct from false
    or (public.rpc_submit_answer(v_room, v_token, 'gate', '["yes"]')->>'correct')::boolean is distinct from false
    or exists (select from public.stage_progress where room_id = v_room and (status <> 'SOLVING' or wrong_attempts <> 0
      or unlocked_hint_ids <> '[]' or unlocked_route_hint_ids <> '[]')) then raise exception 'expired mutation'; end if;
  perform public.rpc_host_room_clock(v_room, null, 30);
  perform public.rpc_unlock_hint(v_room, v_token, 'gate', 'route', 'route');
  perform public.rpc_unlock_hint(v_room, v_token, 'gate', 'hint');
  perform public.rpc_unlock_hint(v_room, v_token, 'gate', 'hint');
  v_event := jsonb_build_object('id', 'finish', 'participantId', v_first->>'playerId', 'at', extract(epoch from now()) * 1000,
    'success', true, 'action', jsonb_build_object('type', 'answer', 'stageId', 'gate', 'submitted', 'yes'));
  if public.rpc_sync_play_event(v_room, v_token, v_event) is distinct from 'accepted' then raise exception 'sync failed'; end if;
  if public.rpc_sync_play_event(v_room, v_token, v_event) is distinct from 'accepted'
    or (select count(*) from public.play_receipts where player_id = v_first->>'playerId') <> 1 then raise exception 'replay failed'; end if;
  perform public.rpc_verify_arrival(v_room, v_second->>'sessionToken', 'gate');
  perform public.rpc_submit_answer(v_room, v_second->>'sessionToken', 'gate', '["yes"]');
  perform public.rpc_host_adjust_score(v_room, v_first->>'playerId', 15);
  v_state := public.rpc_get_player_state(v_room, v_token);
  v_board := public.rpc_host_leaderboard(v_room);
  if v_state->>'totalScore' is distinct from '165' or v_board#>>'{0,totalScore}' is distinct from '165'
    or v_board#>>'{1,totalScore}' is distinct from '150' or v_board#>>'{0,totalHintsUnlocked}' is distinct from '2'
    or v_board is distinct from v_state->'leaderboard'
    or v_board is distinct from public.rpc_get_projector_state(v_room)->'leaderboard' then raise exception 'inconsistent scores: %', v_board; end if;
  if (select count(*) from public.stage_progress where room_id = v_room and is_first_blood) <> 1
    or (select participant_id from public.stage_first_clears where room_id = v_room and stage_id = 'gate') is distinct from v_first->>'playerId'
    then raise exception 'incorrect first clear'; end if;
  begin
    insert into public.stage_first_clears values (v_room, 'gate', v_second->>'playerId');
    raise exception 'duplicate winner accepted';
  exception when unique_violation then null;
  end;
  v_frozen := (v_board#>>'{0,effectiveElapsedMs}')::bigint;
  perform public.rpc_host_room_clock(v_room, 'PAUSED');
  update public.room_sessions set paused_at = paused_at - interval '20 seconds' where id = v_room;
  perform public.rpc_host_room_clock(v_room, 'PLAYING');
  perform public.rpc_host_override_progress(v_room, v_first->>'playerId', 'gate', 'clear');
  if v_frozen is null or v_frozen < 120000 or v_board is distinct from public.rpc_host_leaderboard(v_room)
    then raise exception 'completion changed after pause'; end if;

  v_blueprint := jsonb_set(v_blueprint, '{stages}', (v_blueprint->'stages') || '[
    {"id":"second","orderIndex":1,"arrivalMode":"QR_CODE","locationNote":"Library"},
    {"id":"final","orderIndex":2,"isFinalStage":true,"arrivalMode":"SELF_CONFIRM"}]'::jsonb);
  insert into public.room_sessions (id, room_code, host_id, play_mode, team_rule, allow_split_team, blueprint_snapshot)
    values (v_team_room, v_team_room, v_host, 'TEAM', 'PLAYER_CREATE', false, v_blueprint),
      (v_random_room, v_random_room, v_host, 'TEAM', 'HOST_RANDOM', false, v_blueprint || '{"orderMode":"SEQUENTIAL"}');
  v_first := public.rpc_join_room(v_team_room, 'A', '', null, 'Group');
  v_token := v_first->>'sessionToken';
  v_state := public.rpc_get_player_state(v_team_room, v_token);
  v_team := v_state->>'participantId';
  v_second := public.rpc_join_room(v_team_room, 'B', '', v_team);
  if v_state#>>'{stages,0,isRecommendedStart}' is distinct from 'true' or v_state#>>'{stages,2,status}' is distinct from 'LOCKED'
    then raise exception 'incorrect team map'; end if;
  perform public.rpc_host_room_clock(v_team_room, 'PLAYING');
  perform public.rpc_select_stage(v_team_room, v_token, 'gate');
  begin
    perform public.rpc_select_stage(v_team_room, v_second->>'sessionToken', 'second');
    raise exception 'split selection accepted';
  exception when raise_exception then
    if position('分頭' in sqlerrm) = 0 then raise; end if;
  end;
  if (public.rpc_verify_arrival(v_team_room, v_second->>'sessionToken', 'second')->>'ok')::boolean is distinct from false
    then raise exception 'split arrival accepted'; end if;
  perform public.rpc_verify_arrival(v_team_room, v_token, 'gate');
  perform public.rpc_submit_answer(v_team_room, v_token, 'gate', '["no"]');
  perform public.rpc_submit_answer(v_team_room, v_second->>'sessionToken', 'gate', '["no"]');
  if (select wrong_attempts from public.stage_progress where room_id = v_team_room and stage_id = 'gate') is distinct from 2
    then raise exception 'lost team attempts'; end if;
  for round_number in 1..2 loop
    if round_number = 2 then
      for remaining in reverse 2..1 loop
        v_state := public.rpc_submit_answer(v_team_room, v_token, 'gate', '["no"]');
        if (v_state->>'remainingAttemptsBeforeCooldown')::integer is distinct from remaining
          or v_state->>'cooldownUntil' is not null then raise exception 'cooldown streak did not restart'; end if;
      end loop;
    end if;
    v_before := clock_timestamp();
    v_state := public.rpc_submit_answer(v_team_room, v_token, 'gate', '["no"]');
    v_until := (v_state->>'cooldownUntil')::timestamptz;
    if v_until is null or v_until not between v_before + interval '20 seconds' and clock_timestamp() + interval '20 seconds'
      or v_state->>'remainingAttemptsBeforeCooldown' is distinct from '0' then raise exception 'incorrect cooldown duration'; end if;
    v_state := public.rpc_submit_answer(v_team_room, v_token, 'gate', '["yes"]');
    if v_state->>'correct' is distinct from 'false' or (v_state->>'cooldownUntil')::timestamptz is distinct from v_until
      then raise exception 'accepted or prolonged blocked answer'; end if;
    update public.stage_progress set cooldown_until = clock_timestamp() - interval '1 millisecond'
      where room_id = v_team_room and stage_id = 'gate';
    if not exists (select from public.stage_progress where room_id = v_team_room and stage_id = 'gate'
      and consecutive_wrong = 0 and wrong_attempts = round_number * 3) then raise exception 'incorrect team streak or total'; end if;
  end loop;
  perform public.rpc_host_override_progress(v_team_room, v_team, 'gate', 'clear');
  perform public.rpc_select_stage(v_team_room, v_token, 'second');
  perform public.rpc_request_arrival_help(v_team_room, v_token, 'second');
  v_state := public.rpc_get_player_state(v_team_room, v_token);
  if v_state#>>'{stages,1,helpRequested}' is distinct from 'true' or v_state#>>'{stages,1,locationNote}' is distinct from 'Library'
    or jsonb_array_length(v_state->'joinedNames') is distinct from 2 then raise exception 'missing arrival help or roster'; end if;
  perform public.rpc_host_cancel_arrival_help(v_team_room, v_team, 'second');
  perform public.rpc_host_cancel_arrival_help(v_team_room, v_team, 'second');
  if not exists (select from public.stage_progress where room_id = v_team_room and participant_id = v_team
    and stage_id = 'second' and status = 'NAVIGATING' and not help_requested) then raise exception 'cancel changed arrival'; end if;
  perform public.rpc_request_arrival_help(v_team_room, v_token, 'second');
  v_rescue := public.rpc_host_rescue(v_team_room, v_team, 'second', 'arrive');
  if public.rpc_get_player_state(v_team_room, v_token)#>>'{stages,1,status}' is distinct from 'SOLVING'
    then raise exception 'arrival rescue failed'; end if;
  perform public.rpc_host_undo_rescue(v_team_room, v_rescue);
  v_rescue := public.rpc_host_rescue(v_team_room, v_team, 'second', 'clear');
  perform public.rpc_host_undo_rescue(v_team_room, v_rescue);
  v_state := public.rpc_get_player_state(v_team_room, v_token);
  if v_state#>>'{stages,1,helpRequested}' is distinct from 'true' or v_state#>>'{stages,1,firstClearAvailable}' is distinct from 'true'
    or v_state#>>'{stages,1,status}' is distinct from 'NAVIGATING' then raise exception 'rescue rollback failed'; end if;
  perform public.rpc_host_rescue(v_team_room, v_team, 'second', 'clear');
  perform public.rpc_host_adjust_score(v_team_room, v_team, -10);
  v_state := public.rpc_get_player_state(v_team_room, v_token);
  if v_state#>>'{stages,2,status}' is distinct from 'AVAILABLE' or v_state->>'totalScore' is distinct from '190'
    then raise exception 'team score or final unlock failed'; end if;

  v_token := public.rpc_join_room(v_random_room, 'Random')->>'sessionToken';
  if exists (select from public.teams where room_id = v_random_room) then raise exception 'unexpected random team'; end if;
  perform public.rpc_host_randomize_teams(v_random_room, 2);
  perform public.rpc_host_room_clock(v_random_room, 'PLAYING');
  v_state := public.rpc_get_player_state(v_random_room, v_token);
  if v_state#>>'{stages,1,status}' is distinct from 'LOCKED' or v_state#>>'{stages,0,isRecommendedStart}' is distinct from 'true'
    or (public.rpc_verify_arrival(v_random_room, v_token, 'second')->>'ok')::boolean is distinct from false
    then raise exception 'sequential gate bypass'; end if;
end;
$$;

rollback;
