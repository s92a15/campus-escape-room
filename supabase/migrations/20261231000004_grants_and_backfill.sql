-- 授權 authenticated 角色透過 RLS 存取 public 資料表（anon 仍維持零直接讀表權限，僅能透過 SECURITY DEFINER RPC 互動）
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;

-- 補齊尚未建立 host_profiles 的既有註冊帳號，並將最早註冊的第一位使用者核准為管理者
insert into public.host_profiles (id, email, display_name, is_approved, is_admin)
select
  u.id,
  coalesce(u.email, ''),
  coalesce(nullif(u.raw_user_meta_data->>'full_name', ''), split_part(coalesce(u.email, ''), '@', 1)),
  row_number() over (order by u.created_at asc) = 1,
  row_number() over (order by u.created_at asc) = 1
from auth.users u
where not exists (select 1 from public.host_profiles hp where hp.id = u.id)
on conflict (id) do nothing;

-- 若目前尚無任何已核准管理者，自動核准最早註冊的一位
update public.host_profiles
set is_approved = true, is_admin = true
where id = (
  select id from public.host_profiles order by created_at asc limit 1
)
and not exists (select 1 from public.host_profiles where is_approved = true);
