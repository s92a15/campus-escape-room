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
  v_cd_sec integer;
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
  v_cd_sec := coalesce((v_ac->>'cooldownSeconds')::integer, 20);

  if not v_ok then
    v_prog.wrong_attempts := v_prog.wrong_attempts + 1;
    v_prog.consecutive_wrong := case when v_prog.cooldown_until is null then v_prog.consecutive_wrong + 1 else 1 end;
    v_rem := greatest(0, v_threshold - v_prog.consecutive_wrong);
    if v_rem = 0 then
      v_prog.consecutive_wrong := 0;
      if v_cd_sec > 0 then
        v_cd_until := clock_timestamp() + make_interval(secs => v_cd_sec);
      end if;
    end if;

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
      'message', case when v_cd_until is not null then '答案不正確，已啟動 ' || v_cd_sec || ' 秒冷卻保護。' else '答案不正確，再試試看（再錯 ' || v_rem || ' 次將冷卻）。' end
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
