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
  v_meta text := regexp_replace(coalesce(p_student_meta, ''), '^[[:space:]　]+|[[:space:]　]+$', '', 'g');
begin
  select * into v_room from public.room_sessions where upper(room_code) = upper(btrim(p_room_code)) for update;
  if not found then raise exception '找不到此房間代碼'; end if;
  if v_room.status in ('ENDED', 'ARCHIVED') then raise exception '此場次已結束'; end if;
  if v_room.status <> 'WAITING' and not v_room.allow_late_join then raise exception '本場次已開賽，不開放遲到加入'; end if;
  if v_name = '' then raise exception '請輸入你的冒險暱稱。'; end if;
  if char_length(v_name) > 20 then raise exception '冒險暱稱最多 20 個字。'; end if;
  if v_room.require_class_seat and v_meta = '' then raise exception '本場次必須填寫班級座號，例如 602-15。'; end if;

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

  insert into public.players (id, room_id, team_id, display_name, student_meta, session_token)
  values (v_player_id, v_room.id, v_team_id, v_name, v_meta, v_token);

  insert into public.event_logs (id, room_id, actor_type, actor_id, event_type, payload)
  values ('ev_' || public.gen_safe_code(10), v_room.id, 'PLAYER', v_player_id, 'JOIN', jsonb_build_object('displayName', v_name));

  return jsonb_build_object('roomId', v_room.id, 'playerId', v_player_id, 'sessionToken', v_token);
end;
$$;
