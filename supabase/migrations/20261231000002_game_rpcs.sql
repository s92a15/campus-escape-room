-- 謎境校園（Campus Escape Room）— Security Definer 遊戲 RPC（防作弊、字數方格、冷卻、重連與控場）

-- 工具：產生安全代碼（排除 0/O/1/I/L）
create or replace function public.gen_safe_code(p_len integer default 6)
returns text
language plpgsql
as $$
declare
  chars text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  res text := '';
  i integer;
begin
  for i in 1..p_len loop
    res := res || substr(chars, 1 + floor(random() * length(chars))::integer, 1);
  end loop;
  return res;
end;
$$;

-- 工具：模糊答案正規化
create or replace function public.normalize_answer_text(p_input text, p_opts jsonb)
returns text
language plpgsql
immutable
as $$
declare
  v text := coalesce(p_input, '');
begin
  if coalesce((p_opts->>'normalizeFullWidth')::boolean, true) then
    v := translate(
      v,
      '０１２３４５６７８９ＡＢＣＤＥＦＧＨＩＪＫＬＭＮＯＰＱＲＳＴＵＶＷＸＹＺａｂｃｄｅｆｇｈｉｊｋｌｍｎｏｐｑｒｓｔｕｖｗｘｙｚ　',
      '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz '
    );
  end if;
  if coalesce((p_opts->>'ignoreWhitespace')::boolean, true) then
    v := regexp_replace(v, '\s+', '', 'g');
  else
    v := btrim(v);
  end if;
  if coalesce((p_opts->>'ignorePunctuation')::boolean, true) then
    v := regexp_replace(v, '[^[:alnum:]\u4E00-\u9FFF]+', '', 'g');
  end if;
  if coalesce((p_opts->>'ignoreCase')::boolean, true) then
    v := lower(v);
  end if;
  return v;
end;
$$;

-- 1. 查詢房間基本資訊（供玩家加入頁預覽）
create or replace function public.rpc_peek_room_info(p_room_code text)
returns jsonb
language plpgsql
security definer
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
    'requireClassSeat', v_room.require_class_seat,
    'allowLateJoin', v_room.allow_late_join,
    'status', v_room.status,
    'teams', v_teams
  );
end;
$$;

-- 2. 玩家加入房間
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
as $$
declare
  v_room public.room_sessions;
  v_team_id text := p_team_id;
  v_player_id text := 'pl_' || public.gen_safe_code(10);
  v_token text := 'tok_' || encode(gen_random_bytes(16), 'hex');
  v_name text := btrim(p_display_name);
begin
  select * into v_room from public.room_sessions where upper(room_code) = upper(btrim(p_room_code));
  if not found then raise exception '找不到此房間代碼'; end if;
  if v_room.status in ('ENDED', 'ARCHIVED') then raise exception '此場次已結束'; end if;
  if v_room.status <> 'WAITING' and not v_room.allow_late_join then raise exception '本場次已開賽，不開放遲到加入'; end if;
  if v_name = '' then raise exception '請輸入暱稱'; end if;

  if exists (select 1 from public.players where room_id = v_room.id and lower(display_name) = lower(v_name) and not is_kicked) then
    raise exception '此暱稱已被使用，請換一個名稱';
  end if;

  if v_room.play_mode = 'TEAM' then
    if coalesce(btrim(p_new_team_name), '') <> '' and v_room.team_rule = 'PLAYER_CREATE' then
      v_team_id := 'tm_' || public.gen_safe_code(8);
      insert into public.teams (id, room_id, name) values (v_team_id, v_room.id, btrim(p_new_team_name));
    end if;
    if v_team_id is null then
      select id into v_team_id from public.teams where room_id = v_room.id order by created_at limit 1;
      if v_team_id is null then
        v_team_id := 'tm_' || public.gen_safe_code(8);
        insert into public.teams (id, room_id, name) values (v_team_id, v_room.id, '探險小隊 1');
      end if;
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

-- 3. 讀取玩家安全狀態（嚴格不回傳 acceptedAnswers、arrivalToken、arrivalCode、未解鎖提示）
create or replace function public.rpc_get_player_state(p_room_id text, p_session_token text)
returns jsonb
language plpgsql
security definer
as $$
declare
  v_room public.room_sessions;
  v_player public.players;
  v_participant_id text;
  v_stage jsonb;
  v_stages_out jsonb := '[]'::jsonb;
  v_prog public.stage_progress;
  v_primary_ans text;
  v_slot_count integer;
  v_max_len integer;
  v_ans text;
  v_unlocked_hints jsonb;
  v_hints_out jsonb;
  v_hint jsonb;
  v_team_name text;
  v_team_members jsonb := '[]'::jsonb;
  v_cleared_count integer := 0;
  v_total_score integer := 0;
  v_total_req integer := 0;
begin
  select * into v_player from public.players where room_id = p_room_id and session_token = p_session_token and not is_kicked;
  if not found then return null; end if;

  update public.players set last_seen_at = now() where id = v_player.id;
  select * into v_room from public.room_sessions where id = p_room_id;
  v_participant_id := case when v_room.play_mode = 'TEAM' and v_player.team_id is not null then v_player.team_id else v_player.id end;

  if v_player.team_id is not null then
    select name into v_team_name from public.teams where id = v_player.team_id;
    select coalesce(jsonb_agg(display_name), '[]'::jsonb) into v_team_members from public.players where team_id = v_player.team_id and not is_kicked;
  end if;

  for v_stage in select * from jsonb_array_elements(coalesce(v_room.blueprint_snapshot->'stages', '[]'::jsonb))
  loop
    v_total_req := v_total_req + 1;
    select * into v_prog from public.stage_progress
    where room_id = p_room_id and participant_id = v_participant_id and stage_id = v_stage->>'id';

    if found and v_prog.status = 'CLEARED' then
      v_cleared_count := v_cleared_count + 1;
      v_total_score := v_total_score + v_prog.earned_score;
    end if;

    -- 僅計算字數整數供方格提示，絕不下發答案明文
    v_primary_ans := coalesce(v_stage->'acceptedAnswers'->>0, '1234');
    v_slot_count := coalesce(nullif((v_stage->>'answerSlotCountOverride')::integer, 0), char_length(regexp_replace(v_primary_ans, '\s+', '', 'g')));
    v_max_len := v_slot_count;
    for v_ans in select jsonb_array_elements_text(coalesce(v_stage->'acceptedAnswers', '[]'::jsonb))
    loop
      if char_length(regexp_replace(v_ans, '\s+', '', 'g')) > v_max_len then
        v_max_len := char_length(regexp_replace(v_ans, '\s+', '', 'g'));
      end if;
    end loop;

    v_unlocked_hints := coalesce(v_prog.unlocked_hint_ids, '[]'::jsonb);
    v_hints_out := '[]'::jsonb;
    for v_hint in select * from jsonb_array_elements(coalesce(v_stage->'puzzleHints', '[]'::jsonb))
    loop
      v_hints_out := v_hints_out || jsonb_build_object(
        'id', v_hint->>'id',
        'orderIndex', coalesce((v_hint->>'orderIndex')::integer, 0),
        'title', v_hint->>'title',
        'unlockDelaySec', coalesce((v_hint->>'unlockDelaySec')::integer, 0),
        'penaltyPoints', coalesce((v_hint->>'penaltyPoints')::integer, 0),
        'unlocked', v_unlocked_hints ? (v_hint->>'id'),
        'content', case when v_unlocked_hints ? (v_hint->>'id') then v_hint->>'content' else null end
      );
    end loop;

    v_stages_out := v_stages_out || jsonb_build_object(
      'id', v_stage->>'id',
      'orderIndex', coalesce((v_stage->>'orderIndex')::integer, 0),
      'isFinalStage', coalesce((v_stage->>'isFinalStage')::boolean, false),
      'title', v_stage->>'title',
      'badgeConfig', v_stage->'badgeConfig',
      'status', coalesce(v_prog.status, 'AVAILABLE'),
      'arrivalMode', v_stage->>'arrivalMode',
      'arrivalInputMode', coalesce(v_stage->>'arrivalInputMode', 'BOXED'),
      'arrivalSlotCount', case when v_stage->>'arrivalMode' = 'LOCATION_CODE' then char_length(regexp_replace(coalesce(v_stage->>'arrivalCode', ''), '\s+', '', 'g')) else null end,
      'routeRiddle', case when coalesce(v_prog.status, 'AVAILABLE') in ('NAVIGATING', 'SOLVING', 'CLEARED') then v_stage->>'routeRiddle' else null end,
      'questionContent', case when coalesce(v_prog.status, 'AVAILABLE') in ('SOLVING', 'CLEARED') then v_stage->>'questionContent' else null end,
      'mediaAttachments', case when coalesce(v_prog.status, 'AVAILABLE') in ('SOLVING', 'CLEARED') then coalesce(v_stage->'mediaAttachments', '[]'::jsonb) else '[]'::jsonb end,
      'questionType', v_stage->>'questionType',
      'choices', coalesce(v_stage->'choices', '[]'::jsonb),
      'answerInputMode', coalesce(v_stage->>'answerInputMode', 'BOXED'),
      'answerSlotCount', greatest(1, v_slot_count),
      'allowAnswerOverflow', v_max_len > v_slot_count,
      'puzzleHints', v_hints_out,
      'baseScore', coalesce((v_stage->>'baseScore')::integer, 100),
      'firstBloodBonus', coalesce((v_stage->>'firstBloodBonus')::integer, 0),
      'wrongAttempts', coalesce(v_prog.wrong_attempts, 0),
      'cooldownUntil', v_prog.cooldown_until,
      'arrivedAt', v_prog.arrived_at,
      'clearedAt', v_prog.cleared_at,
      'earnedScore', coalesce(v_prog.earned_score, 0),
      'isFirstBlood', coalesce(v_prog.is_first_blood, false),
      'explanation', case when coalesce(v_prog.status, '') = 'CLEARED' then v_stage->>'explanation' else null end,
      'storyFragment', case when coalesce(v_prog.status, '') = 'CLEARED' then v_stage->>'storyFragment' else null end
    );
  end loop;

  return jsonb_build_object(
    'room', jsonb_build_object(
      'id', v_room.id,
      'roomCode', v_room.room_code,
      'title', v_room.blueprint_snapshot->>'title',
      'themeId', coalesce(v_room.blueprint_snapshot->>'themeId', 'campus'),
      'status', v_room.status,
      'playMode', v_room.play_mode,
      'timeLimitSec', v_room.time_limit_sec,
      'startedAt', v_room.started_at,
      'pausedAt', v_room.paused_at,
      'totalPausedMs', v_room.total_paused_ms,
      'endedAt', v_room.ended_at
    ),
    'player', jsonb_build_object(
      'id', v_player.id,
      'displayName', v_player.display_name,
      'studentMeta', v_player.student_meta,
      'teamId', v_player.team_id,
      'teamName', v_team_name,
      'teamMembers', v_team_members
    ),
    'participantId', v_participant_id,
    'stages', v_stages_out,
    'totalScore', v_total_score,
    'clearedCount', v_cleared_count,
    'totalRequired', v_total_req,
    'isCompleted', v_total_req > 0 and v_cleared_count >= v_total_req,
    'broadcasts', coalesce((select jsonb_agg(b order by b.created_at desc) from (select * from public.broadcasts where room_id = p_room_id order by created_at desc limit 20) b), '[]'::jsonb)
  );
end;
$$;

-- 4. 一次性重連碼接管進度
create or replace function public.rpc_recover_session(p_room_code text, p_recovery_code text)
returns jsonb
language plpgsql
security definer
as $$
declare
  v_room public.room_sessions;
  v_player public.players;
  v_new_token text := 'tok_' || encode(gen_random_bytes(16), 'hex');
begin
  select * into v_room from public.room_sessions where upper(room_code) = upper(btrim(p_room_code));
  if not found then raise exception '找不到此房間'; end if;

  select * into v_player from public.players
  where room_id = v_room.id
    and upper(recovery_code) = upper(btrim(p_recovery_code))
    and recovery_expires_at > now()
    and not is_kicked;
  if not found then raise exception '重連碼無效或已過期'; end if;

  update public.players
  set session_token = v_new_token, recovery_code = null, recovery_expires_at = null, last_seen_at = now()
  where id = v_player.id;

  return jsonb_build_object('roomId', v_room.id, 'playerId', v_player.id, 'sessionToken', v_new_token);
end;
$$;

-- 5. 主持人產生一次性 6 碼重連碼
create or replace function public.rpc_host_generate_recovery_code(p_room_id text, p_player_id text)
returns text
language plpgsql
security definer
as $$
declare
  v_code text := public.gen_safe_code(6);
begin
  if not exists (select 1 from public.room_sessions where id = p_room_id and host_id = auth.uid()) then
    raise exception '無權操作此房間';
  end if;
  update public.players
  set recovery_code = v_code, recovery_expires_at = now() + interval '15 minutes'
  where id = p_player_id and room_id = p_room_id;
  return v_code;
end;
$$;

-- 6. 玩家選擇關卡（進入 NAVIGATING 顯示前往謎語）
create or replace function public.rpc_select_stage(
  p_room_id text,
  p_session_token text,
  p_stage_id text
)
returns void
language plpgsql
security definer
as $$
declare
  v_room public.room_sessions;
  v_player public.players;
  v_participant_id text;
  v_prog public.stage_progress;
begin
  select * into v_player from public.players where room_id = p_room_id and session_token = p_session_token and not is_kicked;
  if not found then raise exception '無效的玩家身分'; end if;
  select * into v_room from public.room_sessions where id = p_room_id;
  v_participant_id := case when v_room.play_mode = 'TEAM' and v_player.team_id is not null then v_player.team_id else v_player.id end;

  select * into v_prog from public.stage_progress
  where room_id = p_room_id and participant_id = v_participant_id and stage_id = p_stage_id;

  if not found then
    insert into public.stage_progress (id, room_id, participant_id, stage_id, status, started_navigating_at)
    values ('pr_' || public.gen_safe_code(10), p_room_id, v_participant_id, p_stage_id, 'NAVIGATING', now());
  elsif v_prog.status in ('AVAILABLE', 'LOCKED') then
    update public.stage_progress set status = 'NAVIGATING', started_navigating_at = now() where id = v_prog.id;
  end if;

  insert into public.event_logs (id, room_id, actor_type, actor_id, event_type, payload)
  values ('ev_' || public.gen_safe_code(10), p_room_id, 'PLAYER', v_player.id, 'SELECT_STAGE', jsonb_build_object('stageId', p_stage_id));
end;
$$;

-- 7. 驗證到達目的地（QR / 地點暗號 / 自行確認）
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
as $$
declare
  v_room public.room_sessions;
  v_player public.players;
  v_stage jsonb;
  v_participant_id text;
  v_prog public.stage_progress;
  v_mode text;
begin
  select * into v_player from public.players where room_id = p_room_id and session_token = p_session_token and not is_kicked;
  if not found then return jsonb_build_object('ok', false, 'message', '無效的玩家身分'); end if;
  select * into v_room from public.room_sessions where id = p_room_id;
  if v_room.status <> 'PLAYING' then return jsonb_build_object('ok', false, 'message', '目前遊戲暫停或尚未開始'); end if;

  select elem into v_stage
  from jsonb_array_elements(coalesce(v_room.blueprint_snapshot->'stages', '[]'::jsonb)) elem
  where elem->>'id' = p_stage_id
  limit 1;
  if v_stage is null then return jsonb_build_object('ok', false, 'message', '找不到關卡'); end if;

  v_mode := coalesce(v_stage->>'arrivalMode', 'SELF_CONFIRM');
  if v_mode = 'QR_CODE' then
    if btrim(coalesce(p_qr_token, '')) <> coalesce(v_stage->>'arrivalToken', '') then
      return jsonb_build_object('ok', false, 'message', 'QR Code 不符合本關卡，請確認現場海報標示');
    end if;
  elsif v_mode = 'LOCATION_CODE' then
    if public.normalize_answer_text(p_location_code, coalesce(v_stage->'matchOptions', '{}'::jsonb))
       <> public.normalize_answer_text(v_stage->>'arrivalCode', coalesce(v_stage->'matchOptions', '{}'::jsonb)) then
      return jsonb_build_object('ok', false, 'message', '地點暗號不正確，請再查看現場線索');
    end if;
  end if;

  v_participant_id := case when v_room.play_mode = 'TEAM' and v_player.team_id is not null then v_player.team_id else v_player.id end;
  select * into v_prog from public.stage_progress
  where room_id = p_room_id and participant_id = v_participant_id and stage_id = p_stage_id;

  if not found then
    insert into public.stage_progress (id, room_id, participant_id, stage_id, status, started_navigating_at, arrived_at)
    values ('pr_' || public.gen_safe_code(10), p_room_id, v_participant_id, p_stage_id, 'SOLVING', now(), now());
  elsif v_prog.status <> 'CLEARED' then
    update public.stage_progress
    set status = 'SOLVING', arrived_at = coalesce(arrived_at, now())
    where id = v_prog.id;
  end if;

  insert into public.event_logs (id, room_id, actor_type, actor_id, event_type, payload)
  values ('ev_' || public.gen_safe_code(10), p_room_id, 'PLAYER', v_player.id, 'ARRIVE', jsonb_build_object('stageId', p_stage_id));

  return jsonb_build_object('ok', true, 'message', '抵達驗證成功，題目已解鎖！');
end;
$$;

-- 8. 提交答案（防冷卻、模糊比對、計分、首殺、完賽檢查）
create or replace function public.rpc_submit_answer(
  p_room_id text,
  p_session_token text,
  p_stage_id text,
  p_submitted jsonb
)
returns jsonb
language plpgsql
security definer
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
  v_sc jsonb;
  v_threshold integer;
  v_cd_base integer;
  v_cd_prog boolean;
  v_cd_sec integer := 0;
  v_cd_until timestamptz := null;
  v_rem integer;
  v_first_blood boolean := false;
  v_hint_penalty integer := 0;
  v_wrong_penalty integer := 0;
  v_earned integer := 0;
  v_cleared_now integer := 0;
  v_total_req integer := 0;
begin
  select * into v_player from public.players where room_id = p_room_id and session_token = p_session_token and not is_kicked;
  if not found then raise exception '無效的玩家身分'; end if;
  select * into v_room from public.room_sessions where id = p_room_id;
  if v_room.status <> 'PLAYING' then
    return jsonb_build_object('correct', false, 'cooldownUntil', null, 'remainingAttemptsBeforeCooldown', 0, 'message', '遊戲目前暫停中，暫時無法送出答案。');
  end if;

  select elem into v_stage
  from jsonb_array_elements(coalesce(v_room.blueprint_snapshot->'stages', '[]'::jsonb)) elem
  where elem->>'id' = p_stage_id
  limit 1;
  if v_stage is null then raise exception '找不到關卡'; end if;

  v_participant_id := case when v_room.play_mode = 'TEAM' and v_player.team_id is not null then v_player.team_id else v_player.id end;
  select * into v_prog from public.stage_progress
  where room_id = p_room_id and participant_id = v_participant_id and stage_id = p_stage_id;

  if not found or v_prog.status in ('LOCKED', 'AVAILABLE', 'NAVIGATING') then
    return jsonb_build_object('correct', false, 'cooldownUntil', null, 'remainingAttemptsBeforeCooldown', 0, 'message', '請先完成抵達驗證再作答。');
  end if;
  if v_prog.status = 'CLEARED' then
    return jsonb_build_object('correct', true, 'alreadyCleared', true, 'cooldownUntil', null, 'remainingAttemptsBeforeCooldown', 0, 'earnedScore', v_prog.earned_score, 'message', '本關已經通關！');
  end if;
  if v_prog.cooldown_until is not null and v_prog.cooldown_until > now() then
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
  v_sc := coalesce(v_room.blueprint_snapshot->'scoringConfig', '{}'::jsonb);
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
      v_cd_until := now() + make_interval(secs => v_cd_sec);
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

  v_first_blood := not exists (
    select 1 from public.stage_progress where room_id = p_room_id and stage_id = p_stage_id and status = 'CLEARED'
  ) and coalesce((v_stage->>'firstBloodBonus')::integer, 0) > 0;

  select coalesce(sum((h->>'penaltyPoints')::integer), 0) into v_hint_penalty
  from jsonb_array_elements(coalesce(v_stage->'puzzleHints', '[]'::jsonb)) h
  where coalesce(v_prog.unlocked_hint_ids, '[]'::jsonb) ? (h->>'id');

  v_wrong_penalty := greatest(0, v_prog.wrong_attempts - coalesce((v_sc->>'freeWrongAttempts')::integer, 2))
    * coalesce((v_sc->>'wrongAnswerPenalty')::integer, 5);

  v_earned := greatest(
    coalesce((v_sc->>'minStageScore')::integer, 0),
    coalesce((v_stage->>'baseScore')::integer, 100)
      + case when v_first_blood then coalesce((v_stage->>'firstBloodBonus')::integer, 0) else 0 end
      - v_hint_penalty
      - v_wrong_penalty
  );

  update public.stage_progress
  set status = 'CLEARED',
      cleared_at = now(),
      cooldown_until = null,
      consecutive_wrong = 0,
      earned_score = v_earned,
      is_first_blood = v_first_blood,
      cleared_by_player_id = v_player.id
  where id = v_prog.id;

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
    'message', case when v_first_blood then '首殺通關！獲得徽章＋' || v_earned || ' 分！' else '答對了！獲得徽章＋' || v_earned || ' 分！' end
  );
end;
$$;

-- 9. 冪等解鎖提示（團隊共用只扣一次分，並驗證延遲時間）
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
begin
  select * into v_player from public.players where room_id = p_room_id and session_token = p_session_token and not is_kicked;
  if not found then return jsonb_build_object('ok', false, 'message', '無效的玩家身分'); end if;
  select * into v_room from public.room_sessions where id = p_room_id;
  v_participant_id := case when v_room.play_mode = 'TEAM' and v_player.team_id is not null then v_player.team_id else v_player.id end;

  select * into v_prog from public.stage_progress
  where room_id = p_room_id and participant_id = v_participant_id and stage_id = p_stage_id;
  if not found then return jsonb_build_object('ok', false, 'message', '請先進入關卡'); end if;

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

  select elem into v_stage from jsonb_array_elements(coalesce(v_room.blueprint_snapshot->'stages', '[]'::jsonb)) elem where elem->>'id' = p_stage_id limit 1;
  select h into v_hint from jsonb_array_elements(coalesce(v_stage->'puzzleHints', '[]'::jsonb)) h where h->>'id' = p_hint_id limit 1;
  if v_hint is null then return jsonb_build_object('ok', false, 'message', '找不到提示'); end if;

  v_delay := coalesce((v_hint->>'unlockDelaySec')::integer, 0);
  if v_prog.arrived_at is not null and v_delay > 0 then
    v_wait := ceil(extract(epoch from (v_prog.arrived_at + make_interval(secs => v_delay) - now())))::integer;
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

-- 10. 大螢幕投影公開狀態（不含答案、Token 與重連碼）
create or replace function public.rpc_get_projector_state(p_room_code text)
returns jsonb
language plpgsql
security definer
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
    'isKicked', is_kicked, 'lastSeenAt', last_seen_at
  )), '[]'::jsonb) into v_players
  from public.players where room_id = v_room.id and not is_kicked;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', id, 'roomId', room_id, 'participantId', participant_id,
    'stageId', stage_id, 'status', status, 'clearedAt', cleared_at,
    'wrongAttempts', wrong_attempts, 'unlockedHintIds', unlocked_hint_ids,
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
    'leaderboard', '[]'::jsonb
  );
end;
$$;

-- 11. 主持人一鍵隨機分組
create or replace function public.rpc_host_randomize_teams(p_room_id text, p_team_count integer)
returns void
language plpgsql
security definer
as $$
declare
  v_room public.room_sessions;
  v_team_ids text[] := array[]::text[];
  v_stage_ids text[];
  v_p record;
  v_idx integer := 0;
  v_tid text;
  i integer;
begin
  select * into v_room from public.room_sessions where id = p_room_id and host_id = auth.uid();
  if not found then raise exception '無權操作此房間'; end if;

  select coalesce(array_agg(s->>'id'), array[]::text[]) into v_stage_ids
  from jsonb_array_elements(coalesce(v_room.blueprint_snapshot->'stages', '[]'::jsonb)) s
  where not coalesce((s->>'isFinalStage')::boolean, false);

  delete from public.teams where room_id = p_room_id;

  for i in 1..greatest(1, p_team_count) loop
    v_tid := 'tm_' || public.gen_safe_code(8);
    insert into public.teams (id, room_id, name, recommended_start_stage_id)
    values (
      v_tid,
      p_room_id,
      '第 ' || i || ' 小隊',
      case when array_length(v_stage_ids, 1) > 0 then v_stage_ids[1 + ((i - 1) % array_length(v_stage_ids, 1))] else null end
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

-- 12. 主持人救援：強制到達 / 補發徽章通關
create or replace function public.rpc_host_override_progress(
  p_room_id text,
  p_participant_id text,
  p_stage_id text,
  p_action text
)
returns void
language plpgsql
security definer
as $$
declare
  v_room public.room_sessions;
  v_stage jsonb;
  v_base_score integer := 100;
begin
  select * into v_room from public.room_sessions where id = p_room_id and host_id = auth.uid();
  if not found then raise exception '無權操作此房間'; end if;

  select elem into v_stage from jsonb_array_elements(coalesce(v_room.blueprint_snapshot->'stages', '[]'::jsonb)) elem where elem->>'id' = p_stage_id limit 1;
  if v_stage is not null then
    v_base_score := coalesce((v_stage->>'baseScore')::integer, 100);
  end if;

  if p_action = 'arrive' then
    insert into public.stage_progress (id, room_id, participant_id, stage_id, status, started_navigating_at, arrived_at, host_override_note)
    values ('pr_' || public.gen_safe_code(10), p_room_id, p_participant_id, p_stage_id, 'SOLVING', now(), now(), '主持人手動解鎖到達')
    on conflict (room_id, participant_id, stage_id)
    do update set status = case when stage_progress.status = 'CLEARED' then 'CLEARED' else 'SOLVING' end,
                  arrived_at = coalesce(stage_progress.arrived_at, now()),
                  host_override_note = '主持人手動解鎖到達';
  elsif p_action = 'clear' then
    insert into public.stage_progress (id, room_id, participant_id, stage_id, status, started_navigating_at, arrived_at, cleared_at, earned_score, host_override_note)
    values ('pr_' || public.gen_safe_code(10), p_room_id, p_participant_id, p_stage_id, 'CLEARED', now(), now(), now(), v_base_score, '主持人補發徽章通關')
    on conflict (room_id, participant_id, stage_id)
    do update set status = 'CLEARED',
                  arrived_at = coalesce(stage_progress.arrived_at, now()),
                  cleared_at = now(),
                  earned_score = greatest(stage_progress.earned_score, v_base_score),
                  cooldown_until = null,
                  host_override_note = '主持人補發徽章通關';
  end if;
end;
$$;

-- 13. 主持人手動調整分數
create or replace function public.rpc_host_adjust_score(
  p_room_id text,
  p_participant_id text,
  p_delta integer,
  p_note text default ''
)
returns void
language plpgsql
security definer
as $$
begin
  if not exists (select 1 from public.room_sessions where id = p_room_id and host_id = auth.uid()) then
    raise exception '無權操作此房間';
  end if;

  update public.teams set score_adjustment = score_adjustment + p_delta
  where room_id = p_room_id and id = p_participant_id;

  insert into public.event_logs (id, room_id, actor_type, actor_id, event_type, payload)
  values ('ev_' || public.gen_safe_code(10), p_room_id, 'HOST', auth.uid()::text, 'HOST_OVERRIDE', jsonb_build_object('participantId', p_participant_id, 'delta', p_delta, 'note', coalesce(p_note, '')));
end;
$$;

-- 開放 RPC 執行權限
grant execute on function public.rpc_peek_room_info(text) to anon, authenticated;
grant execute on function public.rpc_join_room(text, text, text, text, text) to anon, authenticated;
grant execute on function public.rpc_get_player_state(text, text) to anon, authenticated;
grant execute on function public.rpc_select_stage(text, text, text) to anon, authenticated;
grant execute on function public.rpc_verify_arrival(text, text, text, text, text) to anon, authenticated;
grant execute on function public.rpc_submit_answer(text, text, text, jsonb) to anon, authenticated;
grant execute on function public.rpc_unlock_hint(text, text, text, text, text) to anon, authenticated;
grant execute on function public.rpc_recover_session(text, text) to anon, authenticated;
grant execute on function public.rpc_get_projector_state(text) to anon, authenticated;

grant execute on function public.rpc_host_generate_recovery_code(text, text) to authenticated;
grant execute on function public.rpc_host_randomize_teams(text, integer) to authenticated;
grant execute on function public.rpc_host_override_progress(text, text, text, text) to authenticated;
grant execute on function public.rpc_host_adjust_score(text, text, integer, text) to authenticated;
