-- 謎境校園：主持人註冊後自動建立 host_profiles（首位註冊者自動核准為管理者）
create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_is_first boolean;
begin
  select not exists (select 1 from public.host_profiles) into v_is_first;

  insert into public.host_profiles (id, email, display_name, is_approved, is_admin)
  values (
    new.id,
    coalesce(new.email, ''),
    coalesce(nullif(new.raw_user_meta_data->>'full_name', ''), split_part(coalesce(new.email, ''), '@', 1)),
    v_is_first,
    v_is_first
  )
  on conflict (id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_auth_user();

-- 允許已登入主持人更新自己的顯示名稱（不可自行修改 is_approved / is_admin）
drop policy if exists "hosts_update_own_display_name" on public.host_profiles;
create policy "hosts_update_own_display_name" on public.host_profiles
  for update using (id = auth.uid())
  with check (
    id = auth.uid()
    and is_approved = (select hp.is_approved from public.host_profiles hp where hp.id = auth.uid())
    and is_admin = (select hp.is_admin from public.host_profiles hp where hp.id = auth.uid())
  );
