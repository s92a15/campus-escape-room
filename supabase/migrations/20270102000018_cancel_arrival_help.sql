create function public.rpc_host_cancel_arrival_help(p_room_id text, p_participant_id text, p_stage_id text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_room public.room_sessions;
begin
  select * into strict v_room from public.room_sessions where id = p_room_id and host_id = auth.uid() for share;
  if v_room.status not in ('PLAYING', 'PAUSED') then raise exception '目前無法取消解鎖請求。'; end if;
  update public.stage_progress set help_requested = false
    where room_id = p_room_id and participant_id = p_participant_id and stage_id = p_stage_id
      and status = 'NAVIGATING' and help_requested;
end;
$$;

revoke all on function public.rpc_host_cancel_arrival_help(text,text,text) from public, anon, authenticated;
grant execute on function public.rpc_host_cancel_arrival_help(text,text,text) to authenticated;
