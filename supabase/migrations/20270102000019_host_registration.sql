begin;

create table if not exists public.host_registration (
  singleton boolean primary key default true check (singleton),
  is_open boolean not null default false
);

alter table public.host_registration enable row level security;
revoke all on public.host_registration from public, anon, authenticated;
insert into public.host_registration (singleton) values (true) on conflict do nothing;

create or replace function public.can_manage_host_registration()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from auth.users as account
    join public.host_profiles as profile on profile.id = account.id
    where account.id = auth.uid()
      and lower(account.email) = 's92a15@gmail.com'
      and account.email_confirmed_at is not null
      and profile.is_approved and profile.is_admin
  );
$$;

create or replace function public.rpc_get_host_registration()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'open', exists (select 1 from public.host_registration where is_open),
    'canManage', public.can_manage_host_registration()
  );
$$;

create or replace function public.rpc_set_host_registration(p_open boolean)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not public.can_manage_host_registration() then
    raise exception '無權變更教師註冊設定。' using errcode = '42501';
  end if;

  update public.host_registration set is_open = p_open where singleton;
  if not found then raise exception '找不到教師註冊設定。'; end if;
  return p_open;
end;
$$;

create or replace function public.require_host_registration_open()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.host_registration where is_open for share;
  if not found then
    raise exception '暫不開放註冊' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists check_host_registration on auth.users;
create trigger check_host_registration before insert on auth.users
  for each row execute function public.require_host_registration_open();

revoke all on function public.can_manage_host_registration() from public, anon, authenticated;
revoke all on function public.require_host_registration_open() from public, anon, authenticated;
revoke all on function public.rpc_get_host_registration() from public, anon, authenticated;
revoke all on function public.rpc_set_host_registration(boolean) from public, anon, authenticated;
grant execute on function public.rpc_get_host_registration() to anon, authenticated;
grant execute on function public.rpc_set_host_registration(boolean) to authenticated;

commit;
