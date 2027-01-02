begin;

do $$
declare
  manager_address constant text := 's92a15@gmail.com';
  manager_id uuid;
  other_id uuid := gen_random_uuid();
  teacher_id uuid := gen_random_uuid();
begin
  if has_table_privilege('anon', 'public.host_registration', 'select,insert,update,delete')
    or has_table_privilege('authenticated', 'public.host_registration', 'select,insert,update,delete')
    or has_function_privilege('anon', 'public.rpc_set_host_registration(boolean)', 'execute')
    or not has_function_privilege('anon', 'public.rpc_get_host_registration()', 'execute')
    or not has_function_privilege('authenticated', 'public.rpc_set_host_registration(boolean)', 'execute')
    then raise exception '教師註冊設定的權限不正確'; end if;

  update public.host_registration set is_open = true;
  select id into manager_id from auth.users where lower(email) = manager_address;
  if manager_id is null then
    manager_id := gen_random_uuid();
    insert into auth.users (id, email, email_confirmed_at) values (manager_id, manager_address, now());
    update public.host_profiles set is_admin = true, is_approved = true where id = manager_id;
  end if;
  insert into auth.users (id, email, email_confirmed_at) values (other_id, other_id || '@example.invalid', now());
  update public.host_profiles set is_admin = true, is_approved = true where id = other_id;

  perform set_config('request.jwt.claim.sub', other_id::text, true);
  if public.rpc_get_host_registration() <> '{"open": true, "canManage": false}'::jsonb
    then raise exception '其他管理員不應能調整開關'; end if;
  begin
    perform public.rpc_set_host_registration(false);
    raise exception '接受了未授權的設定變更';
  exception when insufficient_privilege then null;
  end;

  perform set_config('request.jwt.claim.sub', manager_id::text, true);
  if public.rpc_get_host_registration() <> '{"open": true, "canManage": true}'::jsonb
    then raise exception '指定管理員無法讀取開關'; end if;
  perform public.rpc_set_host_registration(false);
  perform set_config('request.jwt.claim.sub', '', true);
  if public.rpc_get_host_registration() <> '{"open": false, "canManage": false}'::jsonb
    then raise exception '公開的註冊狀態不正確'; end if;
  begin
    insert into auth.users (id, email) values (teacher_id, teacher_id || '@example.invalid');
    raise exception '關閉時仍能建立帳號';
  exception when insufficient_privilege then
    if sqlerrm <> '暫不開放註冊' then raise; end if;
  end;
  if exists (select 1 from public.host_profiles where id = teacher_id)
    then raise exception '關閉時留下了教師資料'; end if;

  perform set_config('request.jwt.claim.sub', manager_id::text, true);
  perform public.rpc_set_host_registration(true);
  insert into auth.users (id, email) values (teacher_id, teacher_id || '@example.invalid');
  perform public.rpc_set_host_registration(false);
  if not exists (select 1 from public.host_profiles where id = teacher_id and not is_approved and not is_admin)
    then raise exception '重新開放後未保留原有核准流程'; end if;
end;
$$;

rollback;
