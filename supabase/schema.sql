-- TCP Progress Hub production schema (run once in Supabase SQL Editor)
create extension if not exists pgcrypto;
create type public.app_role as enum ('super_admin','company_admin','member','viewer','external_viewer');

create table public.organizations (id uuid primary key default gen_random_uuid(), name text unique not null, created_at timestamptz default now());
create table public.profiles (id uuid primary key references auth.users(id) on delete cascade, full_name text not null, company text not null, role public.app_role not null default 'viewer', created_at timestamptz default now());
create table public.tasks (id text primary key, title text not null, company text not null, owner text not null default '', due_date date not null, status text not null check(status in ('未着手','進行中','レビュー中','完了','遅延')), progress integer not null default 0 check(progress between 0 and 100), priority text not null, weight numeric not null default 1 check(weight > 0), kpi_id text, deliverable text not null default '', notes text not null default '', updated_by uuid references public.profiles(id), updated_at timestamptz not null default now());
create table public.kpis (id text primary key, name text not null, owner text not null, target numeric not null check(target > 0), actual numeric not null default 0, unit text not null, due_date date not null, updated_by uuid references public.profiles(id), updated_at timestamptz default now());
alter table public.tasks add constraint tasks_kpi_fk foreign key(kpi_id) references public.kpis(id) on delete set null;
create table public.update_logs (id text primary key, task_id text references public.tasks(id) on delete cascade, company text not null, author text not null, message text not null, before_data jsonb, after_data jsonb, created_by uuid references public.profiles(id), created_at timestamptz not null default now());
create table public.approvals (id uuid primary key default gen_random_uuid(), task_id text not null references public.tasks(id) on delete cascade, change_type text not null, proposed_data jsonb not null, status text not null default 'pending' check(status in ('pending','approved','rejected')), requested_by uuid not null references public.profiles(id), reviewed_by uuid references public.profiles(id), review_comment text, created_at timestamptz default now(), reviewed_at timestamptz);

create or replace function public.my_company() returns text language sql stable security definer set search_path=public as $$ select company from profiles where id=auth.uid() $$;
create or replace function public.my_role() returns public.app_role language sql stable security definer set search_path=public as $$ select role from profiles where id=auth.uid() $$;
create or replace function public.is_admin() returns boolean language sql stable security definer set search_path=public as $$ select coalesce(my_role()='super_admin',false) $$;

alter table public.organizations enable row level security; alter table public.profiles enable row level security; alter table public.tasks enable row level security; alter table public.kpis enable row level security; alter table public.update_logs enable row level security; alter table public.approvals enable row level security;
create policy org_read on public.organizations for select to authenticated using(true);
create policy profile_read on public.profiles for select to authenticated using(is_admin() or id=auth.uid() or company=my_company());
create policy profile_admin on public.profiles for all to authenticated using(is_admin()) with check(is_admin());
create policy tasks_read on public.tasks for select to authenticated using(my_role()<>'external_viewer' or status='完了');
create policy tasks_insert on public.tasks for insert to authenticated with check(is_admin() or (company=my_company() and my_role() in ('company_admin','member')));
create policy tasks_update on public.tasks for update to authenticated using(is_admin() or (company=my_company() and my_role() in ('company_admin','member'))) with check(is_admin() or company=my_company());
create policy tasks_delete on public.tasks for delete to authenticated using(is_admin() or (company=my_company() and my_role()='company_admin'));
create policy kpis_read on public.kpis for select to authenticated using(my_role()<>'external_viewer');
create policy kpis_write on public.kpis for all to authenticated using(is_admin() or (owner=my_company() and my_role()='company_admin')) with check(is_admin() or (owner=my_company() and my_role()='company_admin'));
create policy logs_read on public.update_logs for select to authenticated using(my_role()<>'external_viewer');
create policy logs_insert on public.update_logs for insert to authenticated with check(company=my_company() or is_admin());
create policy approvals_read on public.approvals for select to authenticated using(is_admin() or requested_by=auth.uid() or exists(select 1 from tasks t where t.id=task_id and t.company=my_company()));
create policy approvals_insert on public.approvals for insert to authenticated with check(requested_by=auth.uid() and my_role() in ('company_admin','member'));
create policy approvals_review on public.approvals for update to authenticated using(is_admin()) with check(is_admin());

-- Auto-create a profile row whenever a new auth user signs up, so users are not
-- stuck on the "利用登録が必要です" screen after logging in. Company/full_name are
-- taken from the sign-up metadata; role defaults to read-only until approved.
create or replace function public.handle_new_user() returns trigger language plpgsql security definer set search_path=public as $$
begin
  insert into public.profiles (id, full_name, company, role)
  values (
    new.id,
    coalesce(nullif(new.raw_user_meta_data->>'full_name',''), split_part(new.email,'@',1)),
    coalesce(nullif(new.raw_user_meta_data->>'company',''), 'JTB'),
    'viewer'
  )
  on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();
-- Fallback for accounts created before the trigger existed. Users may only
-- create their own read-only profile; they cannot grant themselves edit/admin rights.
drop policy if exists profile_self_insert on public.profiles;
create policy profile_self_insert on public.profiles for insert to authenticated
  with check(id=auth.uid() and role='viewer' and company in ('JTB','イトーキ','NOLTY/Edutex','朝日新聞社'));

create or replace function public.touch_updated_at() returns trigger language plpgsql as $$ begin new.updated_at=now(); new.updated_by=auth.uid(); return new; end $$;
create trigger tasks_touch before update on public.tasks for each row execute function public.touch_updated_at(); create trigger kpis_touch before update on public.kpis for each row execute function public.touch_updated_at();
do $$ begin alter publication supabase_realtime add table public.tasks,public.kpis,public.update_logs,public.approvals; exception when duplicate_object then null; end $$;
