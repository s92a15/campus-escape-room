create table public.play_receipts (
  player_id text not null references public.players(id) on delete cascade,
  event_id text not null check (char_length(event_id) between 1 and 100),
  outcome text not null check (outcome in ('accepted', 'closed')),
  occurred_at timestamptz not null,
  received_at timestamptz not null default now(),
  primary key (player_id, event_id)
);
alter table public.play_receipts enable row level security;
revoke all on public.play_receipts from public, anon, authenticated;

create function public.rpc_offline_kit(p_room_id text, p_session_token text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_agg(jsonb_build_object(
    'id', stage->'id', 'matchOptions', jsonb_build_object('ignoreCase', true, 'ignoreWhitespace', true,
      'normalizeFullWidth', true, 'ignorePunctuation', true) || coalesce(stage->'matchOptions', '{}'),
    'routeRiddle', coalesce(stage->>'routeRiddle',''), 'routeRiddleImageUrl', stage->'routeRiddleImageUrl',
    'routeHints', coalesce(stage->'routeHints','[]'), 'questionContent', coalesce(stage->>'questionContent',''),
    'mediaAttachments', coalesce(stage->'mediaAttachments','[]'), 'choices', coalesce(stage->'choices','[]'),
    'puzzleHints', coalesce(stage->'puzzleHints','[]'), 'explanation', coalesce(stage->>'explanation',''), 'storyFragment', coalesce(stage->>'storyFragment',''),
    'arrivalDigest', encode(sha256(convert_to(salt || case when stage->>'arrivalMode' = 'QR_CODE'
      then coalesce(stage->>'arrivalToken','') else public.normalize_answer_text(stage->>'arrivalCode', stage->'matchOptions') end, 'UTF8')), 'hex'),
    'answerDigests', (select coalesce(jsonb_agg(encode(sha256(convert_to(salt || normalized, 'UTF8')), 'hex')), '[]')
      from jsonb_array_elements_text(stage->'acceptedAnswers') answer
      cross join lateral (select public.normalize_answer_text(answer, stage->'matchOptions') as normalized) inputs
      where normalized <> '')
  ))
  from public.room_sessions room join public.players player on player.room_id = room.id
    cross join lateral jsonb_array_elements(room.blueprint_snapshot->'stages') stage
    cross join lateral (select room.id || ':' || (stage->>'id') || ':' as salt) prefix
  where room.id = p_room_id and player.session_token = p_session_token and not player.is_kicked
    and room.status not in ('ENDED','ARCHIVED');
$$;

create function public.rpc_sync_play_event(p_room_id text, p_session_token text, p_event jsonb)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_room public.room_sessions;
  v_player public.players;
  v_progress public.stage_progress;
  v_participant text;
  v_action jsonb := p_event->'action';
  v_stage text := v_action->>'stageId';
  v_result jsonb;
  v_answer jsonb := v_action->'submitted';
  v_outcome text;
begin
  select * into v_room from public.room_sessions where id = p_room_id for share;
  select * into v_player from public.players where room_id = p_room_id and session_token = p_session_token and not is_kicked for update;
  if not found then return 'invalid'; end if;
  select outcome into v_outcome from public.play_receipts where player_id = v_player.id and event_id = p_event->>'id';
  if found then return v_outcome; end if;
  v_outcome := 'accepted';
  v_participant := case when v_room.play_mode = 'TEAM' then v_player.team_id else v_player.id end;
  if v_room.status in ('ENDED','ARCHIVED') or v_participant is distinct from (p_event->>'participantId') then return 'closed'; end if;
  if public.stage_block(v_room, v_participant, v_stage) is not null then return 'retry'; end if;
  select * into v_progress from public.stage_progress where room_id = p_room_id and participant_id = v_participant and stage_id = v_stage;
  if v_progress.status is distinct from 'CLEARED' then
    case v_action->>'type'
      when 'select' then perform public.rpc_select_stage(p_room_id, p_session_token, v_stage);
      when 'arrive' then
        v_result := public.rpc_verify_arrival(p_room_id, p_session_token, v_stage,
          v_action#>>'{proof,qrToken}', v_action#>>'{proof,locationCode}');
        if not (v_result->>'ok')::boolean and (p_event->>'success')::boolean then v_outcome := 'closed'; end if;
      when 'hint' then
        v_result := public.rpc_unlock_hint(p_room_id, p_session_token, v_stage, v_action->>'hintId', v_action->>'kind');
        if not (v_result->>'ok')::boolean then return 'retry'; end if;
      when 'answer' then
        if v_progress.status is distinct from 'SOLVING' or v_progress.cooldown_until > clock_timestamp() then return 'retry'; end if;
        v_result := public.rpc_submit_answer(p_room_id, p_session_token, v_stage,
          case when jsonb_typeof(v_answer) = 'array' then v_answer else jsonb_build_array(v_answer) end);
        if not (v_result->>'correct')::boolean and (p_event->>'success')::boolean then v_outcome := 'closed'; end if;
      else raise exception '不支援的遊戲操作';
    end case;
  end if;
  insert into public.play_receipts(player_id, event_id, occurred_at, outcome)
    values (v_player.id, p_event->>'id', to_timestamp((p_event->>'at')::double precision / 1000), v_outcome);
  return v_outcome;
end;
$$;

revoke all on function public.rpc_offline_kit(text,text), public.rpc_sync_play_event(text,text,jsonb) from public, anon, authenticated;
grant execute on function public.rpc_offline_kit(text,text), public.rpc_sync_play_event(text,text,jsonb) to anon, authenticated;
