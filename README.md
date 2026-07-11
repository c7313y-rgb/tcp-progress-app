# TCP Progress Hub

栃木県 N-E.X.T.ハイスクール TCP コンソーシアム向けの、ログイン制・会社別権限付き進捗管理Webアプリです。Supabaseを共通データ基盤に、タスク、KPI、更新履歴を各社でリアルタイム共有します。

## 実装済み

- メール＋パスワード／マジックリンク認証
- JTB PMO、会社管理者、担当者、閲覧者、外部確認者の5権限
- RLSによる会社別の閲覧・更新・削除制御
- 全体／会社別進捗、KPI達成率、遅延・期限アラート
- タスク・KPIの登録更新、検索、絞り込み、CSV／PDF出力
- PostgreSQL変更のリアルタイム反映と更新フィード
- 重要変更用の承認テーブルと承認者制御
- レスポンシブ表示（PC／タブレット／スマートフォン）

## Supabase初期設定

1. Supabaseでプロジェクトを作成します。
2. SQL Editorで `supabase/schema.sql`、続けて `supabase/seed.sql` を実行します。
3. Authentication → URL Configurationで公開URLをSite URLとRedirect URLsに登録します。
4. Authentication → Usersで最初のJTB管理者ユーザーを作成します。
5. SQL Editorで、作成したユーザーのUUIDを使って次を実行します。

```sql
insert into public.profiles (id, full_name, company, role)
values ('AUTH_USER_UUID', '管理者名', 'JTB', 'super_admin');
```

以降の利用者はAuthenticationで招待し、同様に `profiles` へ登録します。roleは `company_admin`、`member`、`viewer`、`external_viewer` のいずれかです。

## ローカル起動

```bash
cp .env.example .env
# .env にSupabase Project URLとPublishable/anon keyを入力
npm install
npm run dev
```

`VITE_SUPABASE_URL` と `VITE_SUPABASE_ANON_KEY` が未設定の場合のみ、画面確認用のローカルデモモードで動作します。本番運用では必ず両方を設定してください。

## GitHub Pages公開

1. `.github/workflows/deploy.yml` の `VITE_SUPABASE_URL` と `VITE_SUPABASE_ANON_KEY` が、Supabaseダッシュボードの現行値と一致していることを確認します。
2. Settings → Pages → Source を **GitHub Actions** にします。
3. mainブランチへpushすると `.github/workflows/deploy.yml` がビルド・公開します。

Publishable keyをSupabase側でローテーションした場合は、ワークフローの値も同時に更新して再デプロイしてください。値が古いと認証APIが `Invalid API key` を返し、ログインメールは送信されません。

anon/publishable keyはRLSと併用するブラウザ公開用キーです。Service Role Key、Slack Webhook、メールAPIキー、個人情報、実データのバックアップはリポジトリや `VITE_` 環境変数へ保存しないでください。

## 運用上の推奨

- JTB PMOだけを `super_admin` にする
- 各社1〜2名を `company_admin`、実務担当者を `member` にする
- 重要変更は `approvals` に申請し、JTB PMOが承認する
- SupabaseのPoint-in-Time Recoveryまたは定期バックアップを設定する
- 本番開始前に実ユーザー5権限でRLSの受入テストを行う
