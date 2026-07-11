-- ============================================================================
-- ブートストラップSQL（Supabase SQL Editor で1回だけ実行）
-- できること：
--   1) 今後のサインアップで profiles を自動生成するトリガーを作成
--   2) 既存ユーザー（トリガー追加前に作成済み）に profiles 行を補完
--   3) Edutex運用管理アカウントを company_admin（会社管理者）に設定
-- 前提：先に schema.sql を実行してテーブルが作成済みであること。
-- 何度実行しても安全（idempotent）です。
-- ============================================================================

-- 1) サインアップ時に profiles を自動生成するトリガー
create or replace function public.handle_new_user() returns trigger
  language plpgsql security definer set search_path=public as $$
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
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ユーザーが自分の profiles を作成できるフォールバックポリシー
drop policy if exists profile_self_insert on public.profiles;
create policy profile_self_insert on public.profiles
  for insert to authenticated
  with check(id=auth.uid() and role='viewer' and company in ('JTB','イトーキ','NOLTY/Edutex','朝日新聞社'));

-- 2) profiles 行が無い既存ユーザーを補完
insert into public.profiles (id, full_name, company, role)
select u.id,
       coalesce(nullif(u.raw_user_meta_data->>'full_name',''), split_part(u.email,'@',1)),
       coalesce(nullif(u.raw_user_meta_data->>'company',''), 'JTB'),
       'viewer'
from auth.users u
where not exists (select 1 from public.profiles p where p.id = u.id)
on conflict (id) do nothing;

-- 3) Edutexの運用管理アカウントを会社管理者に設定
-- JTB PMOの全体管理者（super_admin）は、JTBの別アカウントへ付与してください。
update public.profiles
set full_name = coalesce(nullif(full_name, ''), 'Edutex 管理者'),
    company = 'NOLTY/Edutex',
    role = 'company_admin'
where id = (select id from auth.users where lower(email) = lower('y_cho@edutex.co.jp'));

-- 確認：登録済みユーザー・ロール・メール確認状態の一覧
select u.email, p.full_name, p.company, p.role, u.email_confirmed_at
from auth.users u left join public.profiles p on p.id = u.id
order by u.created_at;
