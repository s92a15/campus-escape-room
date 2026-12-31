create function public.rpc_save_blueprint(
  p_blueprint jsonb, p_stages jsonb, p_props jsonb, p_expected_updated_at timestamptz
)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v_header public.game_blueprints;
  v_saved public.game_blueprints;
begin
  if jsonb_typeof(p_stages) is distinct from 'array' or jsonb_typeof(p_props) is distinct from 'array' then
    raise exception '關卡或道具格式無效。';
  end if;
  v_header := jsonb_populate_record(null::public.game_blueprints, p_blueprint);
  v_header.owner_id := auth.uid();
  if p_expected_updated_at is null then
    v_header.created_at := clock_timestamp();
    v_header.updated_at := v_header.created_at;
    insert into public.game_blueprints select (v_header).* returning * into strict v_saved;
  else
    update public.game_blueprints set
      title = v_header.title, description = v_header.description, target_audience = v_header.target_audience,
      theme_id = v_header.theme_id, style_anchor = v_header.style_anchor, cover_image_url = v_header.cover_image_url,
      intro_title = v_header.intro_title, intro_content = v_header.intro_content,
      outro_success_content = v_header.outro_success_content, outro_timeout_content = v_header.outro_timeout_content,
      order_mode = v_header.order_mode, has_final_stage = v_header.has_final_stage, time_limit_sec = v_header.time_limit_sec,
      scoring_config = v_header.scoring_config, anti_cheat_config = v_header.anti_cheat_config,
      updated_at = greatest(clock_timestamp(), updated_at + interval '1 microsecond')
    where id = v_header.id and owner_id = auth.uid() and updated_at = p_expected_updated_at
    returning * into v_saved;
    if not found then raise exception '劇本已更新或已刪除，請重新載入後再合併變更。'; end if;
    delete from public.prop_assets where blueprint_id = v_saved.id;
    delete from public.stage_blueprints where blueprint_id = v_saved.id;
  end if;

  if exists (select from jsonb_array_elements(p_stages || p_props) child
             where child->>'blueprint_id' is distinct from v_saved.id) then
    raise exception '關卡或道具不屬於此劇本。';
  end if;
  insert into public.stage_blueprints select * from jsonb_populate_recordset(null::public.stage_blueprints, p_stages);
  if exists (select from jsonb_array_elements(p_props) prop where not exists (
    select from public.stage_blueprints stage where stage.blueprint_id = v_saved.id and stage.id = prop->>'stage_id'
  )) then raise exception '道具找不到對應關卡。'; end if;
  insert into public.prop_assets select * from jsonb_populate_recordset(null::public.prop_assets, p_props);
  return jsonb_build_object('ownerId', v_saved.owner_id, 'createdAt', v_saved.created_at, 'updatedAt', v_saved.updated_at);
end;
$$;
revoke all on function public.rpc_save_blueprint(jsonb,jsonb,jsonb,timestamptz) from public, anon;
grant execute on function public.rpc_save_blueprint(jsonb,jsonb,jsonb,timestamptz) to authenticated;
