-- TCP Progress Hub: login diagnostics and repair
-- Run this file in Supabase SQL Editor after reviewing the default company/role.

-- 1) Diagnose users that can authenticate but cannot enter the app because
--    public.profiles has no corresponding row.
select
  u.id,
  u.email,
  u.email_confirmed_at,
  u.last_sign_in_at,
  p.company,
  p.role
from auth.users u
left join public.profiles p on p.id = u.id
order by u.created_at desc;

-- 2) Automatically create a least-privilege profile for newly created/invited users.
--    Administrators should set user metadata when inviting users:
--    full_name, company, role.
create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, full_name, company, role)
  values (
    new.id,
    coalesce(nullif(new.raw_user_meta_data ->> 'full_name', ''), split_part(coalesce(new.email, '利用者'), '@', 1)),
    coalesce(nullif(new.raw_user_meta_data ->> 'company', ''), 'NOLTY/Edutex'),
    case
      when new.raw_user_meta_data ->> 'role' in ('super_admin','company_admin','member','viewer','external_viewer')
        then (new.raw_user_meta_data ->> 'role')::public.app_role
      else 'viewer'::public.app_role
    end
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_auth_user();

-- 3) Repair existing authentication users that are missing profiles.
--    This uses viewer permission by default for safety. Change company/role afterward.
insert into public.profiles (id, full_name, company, role)
select
  u.id,
  coalesce(nullif(u.raw_user_meta_data ->> 'full_name', ''), split_part(coalesce(u.email, '利用者'), '@', 1)),
  coalesce(nullif(u.raw_user_meta_data ->> 'company', ''), 'NOLTY/Edutex'),
  'viewer'::public.app_role
from auth.users u
left join public.profiles p on p.id = u.id
where p.id is null
on conflict (id) do nothing;

-- 4) Example: promote a specific account after replacing the email address.
-- update public.profiles p
-- set full_name = '張 耀光', company = 'NOLTY/Edutex', role = 'super_admin'
-- from auth.users u
-- where p.id = u.id and lower(u.email) = lower('YOUR_EMAIL@example.com');
