begin;

update public.host_registration set is_open = true;

do $$
declare
  host_id uuid := gen_random_uuid();
  room text := 'fixture_' || host_id;
  team text := 'team_' || host_id;
  player text := 'player_' || host_id;
  state jsonb;
  notifications integer;
begin
  insert into auth.users (id, email) values (host_id, host_id || '@example.invalid');
  insert into public.room_sessions (id, room_code, host_id, play_mode, blueprint_snapshot)
  values (room, room, host_id, 'TEAM', '{
    "title":"Fixture", "outroSuccessContent":"Done", "scoringConfig":{"completionBonus":50},
    "antiCheatConfig":{"cooldownThreshold":4},
    "stages":[{
      "id":"gate", "orderIndex":0, "title":"Gate", "arrivalMode":"SELF_CONFIRM",
      "badgeConfig":{"label":"Gate","color":"green","iconName":"Star"},
      "routeHints":[{"id":"route","penaltyPoints":5,"content":"North"}],
      "questionContent":"Question", "acceptedAnswers":["ABCD","ABCDE"],
      "puzzleHints":[{"id":"hint","title":"Clue","content":"Hint text"}]
    }]
  }');
  insert into public.teams (id, room_id, name, recommended_start_stage_id) values (team, room, 'Test', 'gate');
  insert into public.players (id, room_id, team_id, display_name, session_token)
  values (player, room, team, 'Student', player), (player || '_2', room, team, 'Teammate', player || '_2');

  select count(*) into notifications from realtime.messages where topic = 'player-room:' || room;
  state := public.rpc_get_player_state(room, player);
  if state is null or not (state @> '{
    "room":{"status":"WAITING","antiCheatConfig":{"cooldownThreshold":4,"cooldownSeconds":20}},
    "teams":[{"memberCount":2}], "leaderboard":[{"name":"Test","totalScore":0}], "broadcasts":[],
    "stages":[{"status":"AVAILABLE","isRecommendedStart":true,"answerSlotCount":4,"allowAnswerOverflow":true,
      "routeHints":[{"unlocked":false,"content":null}],"puzzleHints":[{"unlocked":false,"content":null}]}]
  }') then raise exception 'Incomplete lobby state'; end if;
  if (select count(*) from realtime.messages where topic = 'player-room:' || room) <> notifications then
    raise exception 'Reading state must not send another room notification';
  end if;

  update public.room_sessions set status = 'PLAYING', started_at = now() where id = room;
  insert into public.broadcasts (id, room_id, content) values (room, room, 'Ready');
  insert into public.stage_progress (id, room_id, participant_id, stage_id, status, unlocked_route_hint_ids)
  values (room, room, team, 'gate', 'NAVIGATING', '["route"]');
  state := public.rpc_get_player_state(room, player);
  if state is null or not (state @> '{
    "room":{"status":"PLAYING"},"broadcasts":[{"content":"Ready"}],
    "stages":[{"routeHints":[{"unlocked":true,"content":"North"}],"questionContent":null}]
  }') or state#>>'{broadcasts,0,roomId}' is distinct from room or state#>>'{broadcasts,0,createdAt}' is null then
    raise exception 'Incomplete navigation or broadcast state';
  end if;

  update public.stage_progress set status = 'SOLVING', arrived_at = now() where id = room;
  state := public.rpc_get_player_state(room, player);
  if state#>>'{stages,0,questionContent}' is distinct from 'Question' then raise exception 'Missing puzzle'; end if;
  update public.room_sessions set status = 'PAUSED', paused_at = now() where id = room;
  state := public.rpc_get_player_state(room, player);
  if state#>>'{room,status}' is distinct from 'PAUSED' then raise exception 'Missing pause'; end if;
  update public.room_sessions set status = 'PLAYING', paused_at = null where id = room;
  update public.stage_progress set status = 'CLEARED', earned_score = 100, cleared_at = now() where id = room;
  state := public.rpc_get_player_state(room, player);
  if state is null or not (state @> '{
    "room":{"outroSuccessContent":"Done"}, "isCompleted":true, "totalScore":150,
    "leaderboard":[{"totalScore":150,"isCompleted":true,"clearedCount":1}]
  }') then raise exception 'Incomplete completion state'; end if;
  if (select count(*) from realtime.messages where topic = 'player-room:' || room and event = 'changed' and not private)
      <> notifications + 7 then raise exception 'Missing or extra player room notifications'; end if;
end;
$$;

rollback;
