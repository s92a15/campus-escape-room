begin;
create function public.bench_player_rpc(p_operation text, p_args jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  entered_at timestamptz := clock_timestamp();
  result jsonb;
  finished_at timestamptz;
begin
  case p_operation
    when 'ping' then result := 'true'::jsonb;
    when 'rpc_peek_room_info' then
      result := public.rpc_peek_room_info(p_args->>'p_room_code');
    when 'rpc_join_room' then
      result := public.rpc_join_room(p_args->>'p_room_code', p_args->>'p_display_name');
    when 'rpc_get_player_state' then
      if p_args ? 'p_known_revision' then
        result := public.rpc_get_player_state(p_args->>'p_room_id', p_args->>'p_session_token', p_args->>'p_known_revision');
      else
        result := public.rpc_get_player_state(p_args->>'p_room_id', p_args->>'p_session_token');
      end if;
    when 'rpc_offline_kit' then
      result := public.rpc_offline_kit(p_args->>'p_room_id', p_args->>'p_session_token');
    else raise exception 'Unknown probe';
  end case;
  finished_at := clock_timestamp();
  return jsonb_build_object('result', result,
    'dbStartMs', extract(epoch from entered_at) * 1000,
    'statementToEntryMs', extract(epoch from entered_at - statement_timestamp()) * 1000,
    'functionMs', extract(epoch from finished_at - entered_at) * 1000);
end;
$$;
revoke all on function public.bench_player_rpc(text, jsonb) from public, anon, authenticated;
grant execute on function public.bench_player_rpc(text, jsonb) to anon;
notify pgrst, 'reload schema';
commit;
