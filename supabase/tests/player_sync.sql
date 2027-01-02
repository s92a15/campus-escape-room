begin;

update public.host_registration set is_open = true;

do $$
declare
  fixture uuid := gen_random_uuid();
  room text := 'sync_' || fixture;
  joined jsonb;
  player text;
  credential text;
  state jsonb;
  version_id text;
  heartbeat timestamptz;
begin
  if has_function_privilege('anon', 'public.player_state_snapshot(text,text,text)', 'execute')
    or not has_function_privilege('anon', 'public.rpc_get_player_state(text,text,text)', 'execute')
    then raise exception 'Invalid snapshot grants'; end if;
  insert into auth.users (id, email) values (fixture, fixture || '@example.invalid');
  insert into public.room_sessions (id, room_code, host_id, play_mode, blueprint_snapshot)
  values (room, room, fixture, 'SOLO', '{"orderMode":"SEQUENTIAL","stages":[
    {"id":"final","orderIndex":3,"isFinalStage":true},
    {"id":"gate","orderIndex":1,"questionContent":"Hidden","acceptedAnswers":["secret"]},
    {"id":"tower","orderIndex":2,"questionIdea":"Teacher only","questionDraft":"First draft","acceptedAnswers":["342"],
     "puzzleSpec":{"answer":"342","entities":[{"name":"spec-only-sentinel","quantity":3}]},"puzzle_spec":{"answer":"342"}}
  ]}');
  joined := public.rpc_join_room(' ' || upper(room) || ' ', 'Alpha');
  player := joined->>'playerId';
  credential := joined->>'sessionToken';
  begin
    perform public.rpc_join_room(room, 'aLPHa');
    raise exception 'Duplicate active name accepted';
  exception when raise_exception then
    if sqlerrm not like '%暱稱%' then raise; end if;
  end;

  update public.players set last_seen_at = statement_timestamp() - interval '10 seconds' where id = player
    returning last_seen_at into heartbeat;
  state := public.rpc_get_player_state(room, credential);
  version_id := state->>'revision';
  if version_id is null or state#>>'{stages,0,status}' is distinct from 'AVAILABLE'
    or state#>>'{stages,1,status}' is distinct from 'LOCKED' or state#>>'{stages,2,status}' is distinct from 'LOCKED'
    or state#>>'{stages,1,numericAnswer}' is distinct from 'true' or state#>>'{stages,1,answerSlotCount}' is distinct from '3'
    or state::text ~ '"(puzzleSpec|puzzle_spec|acceptedAnswers|questionIdea|questionDraft|blueprintSnapshot|blueprint_snapshot|spec-only-sentinel|342)"'
    or state#>>'{stages,0,questionContent}' is not null or state#>'{stages,0}' ? 'acceptedAnswers'
    or (select last_seen_at from public.players where id = player) is distinct from heartbeat
    then raise exception 'Initial projection or heartbeat throttle failed'; end if;
  update public.players set last_seen_at = statement_timestamp() - interval '1 minute' where id = player;
  state := public.rpc_get_player_state(room, credential, version_id);
  if state->>'unchanged' is distinct from 'true' or state->>'revision' is distinct from version_id
    or state ? 'stages' or state ? 'leaderboard' or state->>'effectiveElapsedMs' is null
    or (select last_seen_at from public.players where id = player) is distinct from statement_timestamp()
    then raise exception 'Clock-only response or heartbeat failed'; end if;

  perform public.rpc_join_room(room, 'Beta');
  state := public.rpc_get_player_state(room, credential, version_id);
  if jsonb_array_length(state->'joinedNames') is distinct from 2 then raise exception 'Stale roster'; end if;
  update public.room_sessions set status = 'PLAYING', started_at = now() where id = room;
  state := public.rpc_get_player_state(room, credential, state->>'revision');
  if state#>>'{room,status}' is distinct from 'PLAYING' then raise exception 'Stale clock'; end if;
  insert into public.stage_progress (id, room_id, participant_id, stage_id, status, help_requested)
  values (room, room, player, 'gate', 'NAVIGATING', true);
  state := public.rpc_get_player_state(room, credential, state->>'revision');
  if state#>>'{stages,0,helpRequested}' is distinct from 'true' then raise exception 'Stale help request'; end if;
  update public.stage_progress set status = 'CLEARED', earned_score = 100 where id = room;
  state := public.rpc_get_player_state(room, credential, state->>'revision');
  if state#>>'{stages,1,status}' is distinct from 'AVAILABLE' or state#>>'{stages,2,status}' is distinct from 'LOCKED'
    or state#>>'{stages,0,helpRequested}' is distinct from 'false' then raise exception 'Stale progress'; end if;
  insert into public.stage_first_clears (room_id, stage_id, participant_id) values (room, 'gate', player);
  state := public.rpc_get_player_state(room, credential, state->>'revision');
  if state#>>'{stages,0,firstClearAvailable}' is distinct from 'false' then raise exception 'Stale first clear'; end if;
  insert into public.stage_progress (id, room_id, participant_id, stage_id, status)
  values (room || '_tower', room, player, 'tower', 'SOLVING');
  state := public.rpc_get_player_state(room, credential, state->>'revision');
  if state#>>'{stages,1,status}' is distinct from 'SOLVING'
    or state::text ~ '"(puzzleSpec|puzzle_spec|acceptedAnswers|spec-only-sentinel|342)"'
    or public.rpc_offline_kit(room, credential)::text ~ '"(puzzleSpec|puzzle_spec|acceptedAnswers|spec-only-sentinel|342)"'
    then raise exception 'Teacher puzzle data in player projection'; end if;
  update public.stage_progress set status = 'CLEARED' where id = room || '_tower';
  state := public.rpc_get_player_state(room, credential, state->>'revision');
  if state#>>'{stages,2,status}' is distinct from 'AVAILABLE' then raise exception 'Final stage locked'; end if;
  if state::text ~ '"(puzzleSpec|puzzle_spec|acceptedAnswers|spec-only-sentinel|342)"'
    then raise exception 'Teacher puzzle data after clear'; end if;
  insert into public.broadcasts (id, room_id, content) values (room, room, 'Ready');
  state := public.rpc_get_player_state(room, credential, state->>'revision');
  if state#>>'{broadcasts,0,content}' is distinct from 'Ready' then raise exception 'Stale broadcast'; end if;
  update public.players set score_adjustment = 7 where id = player;
  state := public.rpc_get_player_state(room, credential, state->>'revision');
  if state->>'totalScore' is distinct from '107' then raise exception 'Stale adjustment'; end if;
  update public.players set is_kicked = true where id = player;
  if public.rpc_get_player_state(room, credential, state->>'revision') is not null
    then raise exception 'Kicked player received cached state'; end if;
end;
$$;

rollback;
