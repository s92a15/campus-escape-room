begin;

update public.host_registration set is_open = true;

do $$
declare
  v_host uuid := gen_random_uuid();
  v_id text := 'bp_' || v_host;
  v_header jsonb;
  v_stages jsonb;
  v_props jsonb;
  v_version timestamptz;
  v_saved jsonb;
begin
  insert into auth.users (id, email) values (v_host, v_host || '@example.invalid');
  perform set_config('request.jwt.claim.sub', v_host::text, true);
  insert into public.game_blueprints (id, owner_id, title) values (v_id, v_host, 'Original');
  insert into public.stage_blueprints (id, blueprint_id, title) values (v_id, v_id, 'Gate');
  insert into public.prop_assets (id, blueprint_id, stage_id, title) values (v_id, v_id, v_id, 'Poster');
  select to_jsonb(header), updated_at into v_header, v_version from public.game_blueprints header where id = v_id;
  select jsonb_agg(stage) into v_stages from public.stage_blueprints stage where blueprint_id = v_id;
  select jsonb_agg(prop) into v_props from public.prop_assets prop where blueprint_id = v_id;
  begin
    perform public.rpc_save_blueprint(v_header || '{"title":"Partial"}', jsonb_set(v_stages, '{0,title}', '"Changed"'),
      jsonb_set(v_props, '{0,status}', '"INVALID"'), v_version);
    raise exception 'invalid prop accepted';
  exception when check_violation then null;
  end;
  if (select to_jsonb(header) from public.game_blueprints header where id = v_id) is distinct from v_header
    or (select jsonb_agg(stage) from public.stage_blueprints stage where blueprint_id = v_id) is distinct from v_stages
    or (select jsonb_agg(prop) from public.prop_assets prop where blueprint_id = v_id) is distinct from v_props
    then raise exception 'partial graph persisted'; end if;
  v_stages := jsonb_set(jsonb_set(v_stages, '{0,question_idea}', '"  書名藏頭  "'), '{0,question_draft}', '"書脊的信"');
  v_props := jsonb_set(jsonb_set(v_props, '{0,is_design}', 'true'), '{0,prompt_zh}', '"印上三個書名"');
  v_saved := public.rpc_save_blueprint(v_header, v_stages, v_props, v_version);
  v_version := (v_saved->>'updatedAt')::timestamptz;
  if not exists (select from public.stage_blueprints where blueprint_id = v_id
      and question_idea = '  書名藏頭  ' and question_draft = '書脊的信')
    or not exists (select from public.prop_assets where stage_id = v_id and is_design and prompt_zh = '印上三個書名')
    then raise exception 'question design did not survive save'; end if;
  v_saved := public.rpc_save_blueprint(v_header || '{"title":"Latest"}', v_stages, '[]', v_version);
  if (v_saved->>'updatedAt')::timestamptz <= v_version or exists (select from public.prop_assets where blueprint_id = v_id)
    then raise exception 'new revision or pruning failed'; end if;
  begin
    perform public.rpc_save_blueprint(v_header, v_stages, v_props, v_version);
    raise exception 'stale edit accepted';
  exception when raise_exception then
    if position('已更新' in sqlerrm) = 0 then raise; end if;
  end;
  begin
    perform public.rpc_save_blueprint(v_header, v_stages, v_props, null);
    raise exception 'import overwrote existing graph';
  exception when unique_violation then null;
  end;
  if (select title from public.game_blueprints where id = v_id) is distinct from 'Latest'
    then raise exception 'newer revision overwritten'; end if;
end;
$$;

rollback;
