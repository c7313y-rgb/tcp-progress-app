import { useEffect, useMemo, useRef, useState } from 'react'
import { Activity, AlertTriangle, BarChart3, CheckCircle2, ChevronDown, Clock3, Cloud, Database, Download, Filter, LayoutDashboard, ListChecks, LogOut, Plus, RefreshCw, Save, Search, ShieldCheck, Trash2, Upload, Users } from 'lucide-react'
import { initialKpis, initialTasks } from './data'
import { isSupabaseConfigured, supabase, supabaseKeyLooksValid } from './supabase'
import { daysUntil, exportBackup, exportKpisCsv, exportTasksCsv, parseBackup } from './utils'
import type { AppRole, Company, KPI, Priority, Profile, Status, Task, UpdateLog } from './types'

const companies: Company[] = ['JTB', 'イトーキ', 'NOLTY/Edutex', '朝日新聞社']
const statuses: Status[] = ['未着手', '進行中', 'レビュー中', '完了', '遅延']
const priorities: Priority[] = ['最重要', '高', '中', '低']
type SortKey = '期限が近い順' | '進捗が低い順' | '優先度順'

function loadLocal<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    return raw ? JSON.parse(raw) as T : fallback
  } catch {
    return fallback
  }
}

const emptyTask = (company: Company): Task => ({
  id: crypto.randomUUID(), title: '', company, owner: '', dueDate: new Date().toISOString().slice(0, 10),
  status: '未着手', progress: 0, priority: '中', kpiId: undefined, deliverable: '', notes: '', updatedAt: new Date().toISOString(),
})

function App() {
  const [authReady, setAuthReady] = useState(!isSupabaseConfigured)
  const [sessionId, setSessionId] = useState<string | null>(null)
  const [recoveringPassword, setRecoveringPassword] = useState(false)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [tasks, setTasks] = useState<Task[]>(() => loadLocal('tcp_tasks', initialTasks))
  const [kpis, setKpis] = useState<KPI[]>(() => loadLocal('tcp_kpis', initialKpis))
  const [logs, setLogs] = useState<UpdateLog[]>(() => loadLocal('tcp_logs', []))
  const [myCompany, setMyCompany] = useState<Company>(() => loadLocal<Company>('tcp_me', 'JTB'))
  const [companyFilter, setCompanyFilter] = useState<'全社' | Company>('全社')
  const [statusFilter, setStatusFilter] = useState<'全て' | Status>('全て')
  const [search, setSearch] = useState('')
  const [sortKey, setSortKey] = useState<SortKey>('期限が近い順')
  const [activeTab, setActiveTab] = useState<'dashboard' | 'tasks' | 'kpi' | 'updates'>('dashboard')
  const [editing, setEditing] = useState<Task | null>(null)
  const [editingKpi, setEditingKpi] = useState<KPI | null>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const [syncing, setSyncing] = useState(false)
  const [lastSync, setLastSync] = useState<string>('ローカル保存')
  const fileRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!supabase) return
    const client = supabase
    const loadProfile = async (id: string) => {
      const { data: userData } = await client.auth.getUser()
      let { data } = await client.from('profiles').select('id,full_name,company,role').eq('id', id).maybeSingle()
      if (!data && userData.user) {
        const metadata = userData.user.user_metadata ?? {}
        const requestedCompany = companies.includes(metadata.company as Company) ? metadata.company as Company : 'JTB'
        const { data: created } = await client.from('profiles').insert({
          id,
          full_name: metadata.full_name || userData.user.email?.split('@')[0] || '利用者',
          company: requestedCompany,
          role: 'viewer',
        }).select('id,full_name,company,role').single()
        data = created
      }
      if (data) {
        const p = { id: data.id, fullName: data.full_name, company: data.company as Company, role: data.role as AppRole }
        setProfile(p); setMyCompany(p.company)
      }
      setAuthReady(true)
    }
    void client.auth.getSession().then(({ data }) => {
      const id = data.session?.user.id ?? null; setSessionId(id)
      if (id) void loadProfile(id); else setAuthReady(true)
    })
    const { data: listener } = client.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') setRecoveringPassword(true)
      const id = session?.user.id ?? null; setSessionId(id); setProfile(null)
      if (id) void loadProfile(id); else setAuthReady(true)
    })
    return () => listener.subscription.unsubscribe()
  }, [])

  useEffect(() => {
    localStorage.setItem('tcp_tasks', JSON.stringify(tasks))
    localStorage.setItem('tcp_kpis', JSON.stringify(kpis))
    localStorage.setItem('tcp_logs', JSON.stringify(logs))
    localStorage.setItem('tcp_me', JSON.stringify(myCompany))
  }, [tasks, kpis, logs, myCompany])

  useEffect(() => {
    const client = supabase
    if (!client) return
    const run = async () => {
      setSyncing(true)
      const [{ data: taskRows }, { data: kpiRows }, { data: logRows }] = await Promise.all([
        client.from('tasks').select('*').order('due_date'),
        client.from('kpis').select('*').order('due_date'),
        client.from('update_logs').select('*').order('created_at', { ascending: false }).limit(100),
      ])
      if (taskRows?.length) setTasks(taskRows.map(fromTaskRow))
      if (kpiRows?.length) setKpis(kpiRows.map(fromKpiRow))
      if (logRows) setLogs(logRows.map(fromLogRow))
      setLastSync(new Date().toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' }))
      setSyncing(false)
    }
    void run()
    const channel = client
      .channel('tcp-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'tasks' }, () => void run())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'kpis' }, () => void run())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'update_logs' }, () => void run())
      .subscribe()
    return () => { void client.removeChannel(channel) }
  }, [])

  const filteredTasks = useMemo(() => {
    const q = search.trim().toLowerCase()
    const rank = { 最重要: 0, 高: 1, 中: 2, 低: 3 } as Record<Priority, number>
    return tasks
      .filter(t =>
        (companyFilter === '全社' || t.company === companyFilter) &&
        (statusFilter === '全て' || t.status === statusFilter) &&
        (!q || [t.title, t.owner, t.deliverable, t.notes].some(v => v.toLowerCase().includes(q))))
      .sort((a, b) => {
        if (sortKey === '進捗が低い順') return a.progress - b.progress
        if (sortKey === '優先度順') return rank[a.priority] - rank[b.priority]
        return a.dueDate.localeCompare(b.dueDate)
      })
  }, [tasks, companyFilter, statusFilter, search, sortKey])

  const overall = Math.round(tasks.reduce((sum, t) => sum + t.progress, 0) / Math.max(tasks.length, 1))
  const done = tasks.filter(t => t.status === '完了').length
  const isOverdue = (t: Task) => t.status !== '完了' && daysUntil(t.dueDate) < 0
  const delayed = tasks.filter(t => t.status === '遅延' || isOverdue(t)).length
  const kpiRate = Math.round(kpis.reduce((sum, k) => sum + Math.min(k.actual / (k.target || 1), 1), 0) / Math.max(kpis.length, 1) * 100)

  const companyProgress = companies.map(c => {
    const own = tasks.filter(t => t.company === c)
    return { company: c, value: Math.round(own.reduce((s, t) => s + t.progress, 0) / Math.max(own.length, 1)), count: own.length }
  })

  const upcoming = useMemo(() => tasks
    .filter(t => t.status !== '完了' && daysUntil(t.dueDate) <= 14)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate)), [tasks])

  const canManageAll = !isSupabaseConfigured || profile?.role === 'super_admin'
  const canEditCompany = (company: Company) => !isSupabaseConfigured || canManageAll || (profile?.company === company && ['company_admin', 'member'].includes(profile.role))
  const canEditKpi = (company: Company) => !isSupabaseConfigured || canManageAll || (profile?.company === company && profile.role === 'company_admin')

  async function saveTask(task: Task, message: string) {
    if (!canEditCompany(task.company)) return alert('この会社の業務を更新する権限がありません。')
    const updated = { ...task, updatedAt: new Date().toISOString() }
    const isNew = !tasks.some(t => t.id === updated.id)
    setTasks(prev => isNew ? [...prev, updated] : prev.map(t => t.id === updated.id ? updated : t))
    addLog(updated.id, message)
    const client = supabase
    if (client) {
      setSyncing(true)
      await client.from('tasks').upsert(toTaskRow(updated))
      setLastSync(new Date().toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' }))
      setSyncing(false)
    }
    setEditing(null)
  }

  async function deleteTask(task: Task) {
    if (!canManageAll && profile?.role !== 'company_admin') return alert('削除は会社管理者以上のみ可能です。')
    if (!confirm(`「${task.title || '無題のタスク'}」を削除しますか？`)) return
    setTasks(prev => prev.filter(t => t.id !== task.id))
    setLogs(prev => prev.filter(l => l.taskId !== task.id))
    if (supabase) await supabase.from('tasks').delete().eq('id', task.id)
    setEditing(null)
  }

  function addLog(taskId: string, message: string) {
    const log: UpdateLog = { id: crypto.randomUUID(), taskId, company: myCompany, author: myCompany, message, createdAt: new Date().toISOString() }
    setLogs(prev => [log, ...prev].slice(0, 200))
    if (supabase) void supabase.from('update_logs').insert(toLogRow(log))
  }

  async function updateKpi(id: string, actual: number) {
    const current = kpis.find(k => k.id === id); if (!current || !canEditKpi(current.owner)) return
    const next = kpis.map(k => k.id === id ? { ...k, actual } : k)
    setKpis(next)
    if (supabase) await supabase.from('kpis').upsert(toKpiRow(next.find(k => k.id === id)!))
  }

  function saveKpi(kpi: KPI) {
    if (!canEditKpi(kpi.owner)) return alert('KPIを更新する権限がありません。')
    setKpis(prev => prev.some(k => k.id === kpi.id) ? prev.map(k => k.id === kpi.id ? kpi : k) : [...prev, kpi])
    if (supabase) void supabase.from('kpis').upsert(toKpiRow(kpi))
    setEditingKpi(null)
  }

  function deleteKpi(id: string) {
    if (!confirm('このKPIを削除しますか？')) return
    setKpis(prev => prev.filter(k => k.id !== id))
    setTasks(prev => prev.map(t => t.kpiId === id ? { ...t, kpiId: undefined } : t))
    if (supabase) void supabase.from('kpis').delete().eq('id', id)
    setEditingKpi(null)
  }

  function handleImport(file: File) {
    const reader = new FileReader()
    reader.onload = () => {
      try {
        const backup = parseBackup(String(reader.result))
        if (!confirm(`取り込むと現在のデータを置き換えます。\nタスク${backup.tasks.length}件・KPI${backup.kpis.length}件を読み込みますか？`)) return
        setTasks(backup.tasks); setKpis(backup.kpis); setLogs(backup.logs)
        alert('取り込みが完了しました。')
      } catch (e) {
        alert('取り込みに失敗しました: ' + (e as Error).message)
      }
    }
    reader.readAsText(file)
    setMenuOpen(false)
  }

  function resetDemo() {
    if (!confirm('デモデータに戻します。現在の内容は失われます。よろしいですか？')) return
    setTasks(initialTasks); setKpis(initialKpis); setLogs([])
    setMenuOpen(false)
  }

  const titles = { dashboard: '全体進捗ダッシュボード', tasks: '業務・役割管理', kpi: 'KPI管理', updates: '更新履歴' }

  if (!authReady) return <div className="auth-page"><div className="auth-card"><div className="brand-mark">TCP</div><h1>接続しています</h1><p>安全なワークスペースを準備中です。</p></div></div>
  if (isSupabaseConfigured && !sessionId) return <Login />
  if (isSupabaseConfigured && sessionId && recoveringPassword) return <PasswordRecovery onDone={() => setRecoveringPassword(false)} />
  if (isSupabaseConfigured && sessionId && !profile) return <div className="auth-page"><div className="auth-card"><ShieldCheck size={32}/><h1>利用登録が必要です</h1><p>管理者に招待を依頼してください。ログイン済みアカウントにプロフィールが登録されると利用できます。</p><button className="ghost" onClick={() => supabase?.auth.signOut()}><LogOut size={16}/>ログアウト</button></div></div>

  return <div className="app-shell">
    <aside className="sidebar">
      <div className="brand"><div className="brand-mark">TCP</div><div><strong>Progress Hub</strong><span>栃木県 N-E.X.T.</span></div></div>
      <nav>
        <NavItem active={activeTab === 'dashboard'} icon={<LayoutDashboard size={18} />} label="ダッシュボード" onClick={() => setActiveTab('dashboard')} />
        <NavItem active={activeTab === 'tasks'} icon={<ListChecks size={18} />} label="業務・役割管理" onClick={() => setActiveTab('tasks')} />
        <NavItem active={activeTab === 'kpi'} icon={<BarChart3 size={18} />} label="KPI管理" onClick={() => setActiveTab('kpi')} />
        <NavItem active={activeTab === 'updates'} icon={<Activity size={18} />} label="更新履歴" onClick={() => setActiveTab('updates')} />
      </nav>
      <div className="me-box">
        <label>{profile?.fullName ?? 'デモ利用者'}</label>
        <div className="select-wrap dark"><Users size={15} /><select value={myCompany} disabled={Boolean(profile)} onChange={e => setMyCompany(e.target.value as Company)}>{companies.map(c => <option key={c}>{c}</option>)}</select><ChevronDown size={14} /></div>
        <small>{profile ? roleLabel(profile.role) : 'ローカルデモモード'}</small>
      </div>
      <div className="sync-box">
        <div className="sync-title"><Cloud size={16} />共有・同期</div>
        <p>{isSupabaseConfigured ? 'Supabase リアルタイム同期' : 'ローカル保存（端末内）'}</p>
        <small>{syncing ? '同期中...' : `最終同期: ${lastSync}`}</small>
      </div>
    </aside>

    <main>
      <header className="topbar">
        <div><h1>{titles[activeTab]}</h1><p>8/3提案・8/6プレゼン・採択後100日を一元管理</p></div>
        <div className="top-actions">
          {profile && <button className="ghost" onClick={() => supabase?.auth.signOut()}><LogOut size={16}/>ログアウト</button>}
          <span className={`connection ${isSupabaseConfigured ? 'online' : ''}`}><Database size={15} />{isSupabaseConfigured ? '共有DB接続中' : 'ローカルモード'}</span>
          <div className="menu-wrap">
            <button className="ghost" onClick={() => setMenuOpen(o => !o)}><Download size={16} />出力・共有<ChevronDown size={14} /></button>
            {menuOpen && <div className="dropdown" onMouseLeave={() => setMenuOpen(false)}>
              <button onClick={() => { exportTasksCsv(filteredTasks, kpis); setMenuOpen(false) }}><Download size={15} />業務一覧をCSV出力</button>
              <button onClick={() => { exportKpisCsv(kpis); setMenuOpen(false) }}><Download size={15} />KPIをCSV出力</button>
              <button onClick={() => { exportBackup(tasks, kpis, logs); setMenuOpen(false) }}><Download size={15} />全データをJSON保存</button>
              <button onClick={() => fileRef.current?.click()}><Upload size={15} />JSONを取り込み</button>
              <button onClick={() => { window.print(); setMenuOpen(false) }}><ListChecks size={15} />印刷 / PDF</button>
              <button className="danger" onClick={resetDemo}><RefreshCw size={15} />デモデータに戻す</button>
            </div>}
          </div>
          <input ref={fileRef} type="file" accept="application/json" hidden onChange={e => { const f = e.target.files?.[0]; if (f) handleImport(f); e.target.value = '' }} />
        </div>
      </header>

      {(activeTab === 'dashboard' || activeTab === 'tasks') && <section className="filters">
        <div className="search-wrap"><Search size={16} /><input placeholder="業務名・担当者・メモを検索" value={search} onChange={e => setSearch(e.target.value)} /></div>
        <div className="select-wrap"><Users size={16} /><select value={companyFilter} onChange={e => setCompanyFilter(e.target.value as '全社' | Company)}><option>全社</option>{companies.map(c => <option key={c}>{c}</option>)}</select><ChevronDown size={15} /></div>
        <div className="select-wrap"><Filter size={16} /><select value={statusFilter} onChange={e => setStatusFilter(e.target.value as '全て' | Status)}><option>全て</option>{statuses.map(s => <option key={s}>{s}</option>)}</select><ChevronDown size={15} /></div>
        <div className="select-wrap"><BarChart3 size={16} /><select value={sortKey} onChange={e => setSortKey(e.target.value as SortKey)}><option>期限が近い順</option><option>進捗が低い順</option><option>優先度順</option></select><ChevronDown size={15} /></div>
      </section>}

      {activeTab === 'dashboard' && <>
        <section className="metric-grid">
          <Metric title="全体進捗" value={`${overall}%`} detail={`${tasks.length}件のタスク`} icon={<Activity />} tone="blue" />
          <Metric title="KPI達成率" value={`${kpiRate}%`} detail={`${kpis.length}指標を管理`} icon={<BarChart3 />} tone="green" />
          <Metric title="完了タスク" value={`${done}件`} detail={`残り ${tasks.length - done}件`} icon={<CheckCircle2 />} tone="teal" />
          <Metric title="遅延・期限超過" value={`${delayed}件`} detail="要フォロー" icon={<AlertTriangle />} tone="red" />
        </section>
        <section className="dashboard-grid">
          <div className="panel"><div className="panel-head"><div><h2>会社別進捗</h2><p>担当タスクの平均進捗率</p></div></div><div className="company-bars">{companyProgress.map(c => <div key={c.company} className="bar-row"><span>{c.company}<small>{c.count}件</small></span><div className="bar-track"><div style={{ width: `${c.value}%` }} /></div><strong>{c.value}%</strong></div>)}</div></div>
          <div className="panel"><div className="panel-head"><div><h2>期限アラート（2週間以内）</h2><p>未完了で締切が近い業務</p></div></div><div className="mini-list">{upcoming.length ? upcoming.slice(0, 6).map(t => { const d = daysUntil(t.dueDate); return <button key={t.id} onClick={() => setEditing(t)}><span className={`dot ${t.status}`}></span><div><strong>{t.title}</strong><small>{t.company}・{t.owner || '担当未設定'}</small></div><b className={d < 0 ? 'overdue' : d <= 3 ? 'soon' : ''}>{d < 0 ? `${-d}日超過` : d === 0 ? '本日' : `あと${d}日`}</b></button> }) : <div className="empty">2週間以内の締切はありません。</div>}</div></div>
          <div className="panel wide"><div className="panel-head"><div><h2>KPIサマリー</h2><p>目標値に対する実績</p></div><button className="ghost sm" onClick={() => setActiveTab('kpi')}>KPI管理へ</button></div><div className="kpi-summary">{kpis.map(k => { const pct = Math.min(Math.round(k.actual / (k.target || 1) * 100), 100); return <div key={k.id} className="kpi-card"><div><strong>{k.name}</strong><span>{k.owner}</span></div><div className="kpi-number">{k.actual}<small> / {k.target}{k.unit}</small></div><div className="progress"><div style={{ width: `${pct}%` }} /></div></div> })}</div></div>
        </section>
      </>}

      {activeTab === 'tasks' && <section className="panel table-panel">
        <div className="panel-head"><div><h2>業務一覧</h2><p>各社が担当者・進捗・ステータスを直接更新</p></div><div className="head-actions"><span className="count">{filteredTasks.length}件</span>{canEditCompany(myCompany) && <button className="primary sm" onClick={() => setEditing(emptyTask(myCompany))}><Plus size={16} />タスク追加</button>}</div></div>
        <div className="task-table"><div className="task-row task-head"><span>業務</span><span>会社</span><span>担当者</span><span>期限</span><span>進捗</span><span>状態</span></div>
          {filteredTasks.length ? filteredTasks.map(t => { const over = isOverdue(t); return <button className="task-row" key={t.id} onClick={() => setEditing(t)}><span><strong><em className={`pri ${t.priority}`}>{t.priority}</em>{t.title}</strong><small>{t.deliverable || '成果物未設定'}</small></span><span>{t.company}</span><span>{t.owner || '—'}</span><span className={over ? 'due-over' : ''}>{t.dueDate}{over && <small>期限超過</small>}</span><span><div className="inline-progress"><div style={{ width: `${t.progress}%` }} /></div><b>{t.progress}%</b></span><span><em className={`status ${t.status}`}>{t.status}</em></span></button> }) : <div className="empty">条件に合う業務がありません。</div>}
        </div>
      </section>}

      {activeTab === 'kpi' && <section className="panel">
        <div className="panel-head"><div><h2>KPI入力</h2><p>実績値を更新すると達成率へ即時反映</p></div>{canEditKpi(myCompany) && <button className="primary sm" onClick={() => setEditingKpi({ id: crypto.randomUUID(), name: '', owner: myCompany, target: 1, actual: 0, unit: '件', dueDate: new Date().toISOString().slice(0, 10) })}><Plus size={16} />KPI追加</button>}</div>
        <div className="kpi-editor">{kpis.map(k => <div key={k.id} className="kpi-edit-row"><div><strong>{k.name}</strong><span>{k.owner}・期限 {k.dueDate}</span></div><div className="kpi-input"><input type="number" min="0" value={k.actual} onChange={e => updateKpi(k.id, Number(e.target.value))} /><span>/ {k.target}{k.unit}</span></div><div className="progress"><div style={{ width: `${Math.min(k.actual / (k.target || 1) * 100, 100)}%` }} /></div><b>{Math.round(k.actual / (k.target || 1) * 100)}%</b><button className="icon-btn" onClick={() => setEditingKpi(k)} title="編集">✎</button></div>)}</div>
      </section>}

      {activeTab === 'updates' && <section className="panel"><div className="panel-head"><div><h2>更新履歴</h2><p>各社の変更を時系列で確認</p></div><span className="count">{logs.length}件</span></div><div className="timeline">{logs.length ? logs.map(l => <div key={l.id}><span className="timeline-icon"><Clock3 size={16} /></span><div><strong>{l.message}</strong><p>{l.company}・{l.author}</p><small>{new Date(l.createdAt).toLocaleString('ja-JP')}</small></div></div>) : <div className="empty">まだ更新履歴はありません。</div>}</div></section>}
    </main>

    {editing && <TaskModal task={editing} kpis={kpis} isNew={!tasks.some(t => t.id === editing.id)} onClose={() => setEditing(null)} onSave={saveTask} onDelete={deleteTask} />}
    {editingKpi && <KpiModal kpi={editingKpi} isNew={!kpis.some(k => k.id === editingKpi.id)} onClose={() => setEditingKpi(null)} onSave={saveKpi} onDelete={deleteKpi} />}
  </div>
}

function NavItem({ active, icon, label, onClick }: { active: boolean; icon: React.ReactNode; label: string; onClick: () => void }) { return <button className={active ? 'active' : ''} onClick={onClick}>{icon}<span>{label}</span></button> }
function Metric({ title, value, detail, icon, tone }: { title: string; value: string; detail: string; icon: React.ReactNode; tone: string }) { return <div className={`metric ${tone}`}><div className="metric-icon">{icon}</div><div><span>{title}</span><strong>{value}</strong><small>{detail}</small></div></div> }

// Map raw Supabase auth errors to actionable Japanese guidance, so a
// misconfiguration is not hidden behind a generic "wrong password" message.
function describeAuthError(raw: string): string {
  const m = (raw || '').toLowerCase()
  if (m.includes('api key') || m.includes('invalid jwt') || m.includes('jwt'))
    return `設定エラー：Supabaseの公開キー（VITE_SUPABASE_ANON_KEY）が無効です。GitHubのSecretsとSupabaseのキーを確認してください。（${raw}）`
  if (m.includes('email not confirmed'))
    return 'メール確認が完了していません。登録時に届いた最新の確認メールを開き、本文のリンクを押してください。'
  if (m.includes('invalid login credentials'))
    return 'メールアドレスまたはパスワードが違います。アカウント未作成の場合は下の「新規登録」から作成してください。'
  if (m.includes('email logins are disabled') || m.includes('signups not allowed') || m.includes('signup is disabled'))
    return '登録／メールログインが無効です。Supabase の Authentication 設定で Email プロバイダと Sign up を有効にしてください。'
  if (m.includes('rate limit') || m.includes('too many'))
    return 'メール送信回数の上限に達しました。しばらく待ってから、1回だけ再送してください。'
  if (m.includes('failed to fetch') || m.includes('network'))
    return '通信エラー：SupabaseのURL設定、またはネットワークをご確認ください。'
  return `エラー：${raw}`
}

function Login() {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin')
  const [email, setEmail] = useState(''), [password, setPassword] = useState('')
  const [fullName, setFullName] = useState(''), [company, setCompany] = useState<Company>('JTB')
  const [busy, setBusy] = useState(false), [message, setMessage] = useState(''), [ok, setOk] = useState(false)
  const configError = !supabaseKeyLooksValid

  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setMessage(''); setOk(false)
    try {
      if (mode === 'signin') {
        const { error } = await supabase!.auth.signInWithPassword({ email, password })
        if (error) setMessage(describeAuthError(error.message))
      } else {
        const { data, error } = await supabase!.auth.signUp({
          email, password,
          options: { data: { full_name: fullName || email.split('@')[0], company } },
        })
        if (error) setMessage(describeAuthError(error.message))
        else if (!data.session) { setOk(true); setMessage('確認メールを送信しました。メール内のリンクを開いてください。初回登録は閲覧権限で開始し、編集権限は会社管理者が承認します。') }
      }
    } catch (err) {
      setMessage(describeAuthError((err as Error).message))
    }
    setBusy(false)
  }

  const magic = async () => {
    if (!email) return setMessage('メールアドレスを入力してください。')
    setBusy(true); setMessage(''); setOk(false)
    const { error } = await supabase!.auth.signInWithOtp({ email, options: { emailRedirectTo: `${window.location.origin}${window.location.pathname}`, shouldCreateUser: false } })
    if (error) setMessage(describeAuthError(error.message))
    else { setOk(true); setMessage('ログインリンクをメールで送信しました。') }
    setBusy(false)
  }

  const resetPassword = async () => {
    if (!email) return setMessage('先にメールアドレスを入力してください。')
    setBusy(true); setMessage(''); setOk(false)
    const { error } = await supabase!.auth.resetPasswordForEmail(email, { redirectTo: `${window.location.origin}${window.location.pathname}` })
    if (error) setMessage(describeAuthError(error.message))
    else { setOk(true); setMessage('パスワード再設定メールを送信しました。メール内のリンクを開いてください。') }
    setBusy(false)
  }

  return <div className="auth-page"><form className="auth-card" onSubmit={submit}>
    <div className="brand-mark">TCP</div>
    <span className="eyebrow">TOCHIGI CONSORTIUM</span>
    <h1>Progress Hub</h1>
    <p>各社の業務・KPI・意思決定を、安全にひとつの場所で。</p>
    {configError && <div className="auth-message" style={{ background: '#fef2f2', color: '#b91c1c', border: '1px solid #fecaca' }}>設定エラー：SupabaseのURLまたは公開キーが未設定です。管理者へお問い合わせください。</div>}
    {mode === 'signup' && <>
      <label>お名前<input value={fullName} onChange={e => setFullName(e.target.value)} placeholder="山田 太郎" /></label>
      <label>所属会社<select value={company} onChange={e => setCompany(e.target.value as Company)}>{companies.map(c => <option key={c}>{c}</option>)}</select></label>
    </>}
    <label>メールアドレス<input type="email" required value={email} onChange={e => setEmail(e.target.value)} placeholder="name@company.jp" /></label>
    <label>パスワード<input type="password" required minLength={6} value={password} onChange={e => setPassword(e.target.value)} placeholder="6文字以上" /></label>
    {message && <div className="auth-message" style={ok ? { background: '#ecfdf5', color: '#047857', border: '1px solid #a7f3d0' } : undefined}>{message}</div>}
    <button className="primary" disabled={busy}>{busy ? '処理中…' : mode === 'signin' ? 'ログイン' : '新規登録'}</button>
    <button type="button" className="magic-link" onClick={() => { setMode(mode === 'signin' ? 'signup' : 'signin'); setMessage(''); setOk(false) }} disabled={busy}>{mode === 'signin' ? 'アカウントをお持ちでない方は「新規登録」' : 'すでにアカウントをお持ちの方は「ログイン」'}</button>
    <button type="button" className="magic-link" onClick={magic} disabled={busy}>メールのログインリンクを受け取る</button>
    {mode === 'signin' && <button type="button" className="magic-link" onClick={resetPassword} disabled={busy}>パスワードを忘れた方</button>}
    <small><ShieldCheck size={14}/>会社別のアクセス権限で保護されています</small>
  </form></div>
}

function PasswordRecovery({ onDone }: { onDone: () => void }) {
  const [password, setPassword] = useState(''), [confirmation, setConfirmation] = useState('')
  const [busy, setBusy] = useState(false), [message, setMessage] = useState('')

  const updatePassword = async (e: React.FormEvent) => {
    e.preventDefault(); setMessage('')
    if (password.length < 8) return setMessage('新しいパスワードは8文字以上で入力してください。')
    if (password !== confirmation) return setMessage('確認用パスワードが一致しません。')
    setBusy(true)
    const { error } = await supabase!.auth.updateUser({ password })
    setBusy(false)
    if (error) return setMessage(describeAuthError(error.message))
    onDone()
  }

  return <div className="auth-page"><form className="auth-card" onSubmit={updatePassword}>
    <div className="brand-mark">TCP</div>
    <span className="eyebrow">PASSWORD RECOVERY</span>
    <h1>新しいパスワードを設定</h1>
    <p>今後のログインに使用するパスワードを入力してください。</p>
    <label>新しいパスワード<input type="password" required minLength={8} autoComplete="new-password" value={password} onChange={e => setPassword(e.target.value)} placeholder="8文字以上" /></label>
    <label>新しいパスワード（確認）<input type="password" required minLength={8} autoComplete="new-password" value={confirmation} onChange={e => setConfirmation(e.target.value)} /></label>
    {message && <div className="auth-message">{message}</div>}
    <button className="primary" disabled={busy}>{busy ? '更新中…' : 'パスワードを更新'}</button>
  </form></div>
}

const roleLabel = (role: AppRole) => ({ super_admin: 'JTB PMO・全体管理者', company_admin: '会社管理者', member: '担当者', viewer: '閲覧者', external_viewer: '外部確認者' }[role])

function TaskModal({ task, kpis, isNew, onClose, onSave, onDelete }: { task: Task; kpis: KPI[]; isNew: boolean; onClose: () => void; onSave: (t: Task, m: string) => void; onDelete: (t: Task) => void }) {
  const [form, setForm] = useState(task)
  const canSave = form.title.trim().length > 0
  return <div className="modal-backdrop" onMouseDown={onClose}><div className="modal" onMouseDown={e => e.stopPropagation()}>
    <div className="modal-head"><div><h2>{isNew ? 'タスク新規作成' : 'タスク更新'}</h2><p>{form.company}</p></div><button onClick={onClose}>×</button></div>
    <div className="form-grid">
      <label className="full">業務名<input value={form.title} placeholder="例：ヒアリング質問票の作成" onChange={e => setForm({ ...form, title: e.target.value })} /></label>
      <label>担当会社<select value={form.company} onChange={e => setForm({ ...form, company: e.target.value as Company })}>{companies.map(c => <option key={c}>{c}</option>)}</select></label>
      <label>担当者<input value={form.owner} placeholder="氏名" onChange={e => setForm({ ...form, owner: e.target.value })} /></label>
      <label>期限<input type="date" value={form.dueDate} onChange={e => setForm({ ...form, dueDate: e.target.value })} /></label>
      <label>状態<select value={form.status} onChange={e => setForm({ ...form, status: e.target.value as Status })}>{statuses.map(s => <option key={s}>{s}</option>)}</select></label>
      <label>優先度<select value={form.priority} onChange={e => setForm({ ...form, priority: e.target.value as Priority })}>{priorities.map(p => <option key={p}>{p}</option>)}</select></label>
      <label>進捗率（%）<input type="number" min="0" max="100" value={form.progress} onChange={e => setForm({ ...form, progress: Math.max(0, Math.min(100, Number(e.target.value))) })} /></label>
      <label>関連KPI<select value={form.kpiId ?? ''} onChange={e => setForm({ ...form, kpiId: e.target.value || undefined })}><option value="">なし</option>{kpis.map(k => <option key={k.id} value={k.id}>{k.name}</option>)}</select></label>
      <label className="full">成果物<input value={form.deliverable} placeholder="提出物・アウトプット" onChange={e => setForm({ ...form, deliverable: e.target.value })} /></label>
      <label className="full">メモ<textarea rows={4} value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} /></label>
    </div>
    <div className="modal-actions">
      {!isNew && <button className="ghost danger" onClick={() => onDelete(form)}><Trash2 size={16} />削除</button>}
      <div className="spacer" />
      <button className="ghost" onClick={onClose}>キャンセル</button>
      <button className="primary" disabled={!canSave} onClick={() => onSave(form, `${form.title}を${isNew ? '作成' : '更新'}`)}><Save size={16} />{isNew ? '作成' : '保存'}</button>
    </div>
  </div></div>
}

function KpiModal({ kpi, isNew, onClose, onSave, onDelete }: { kpi: KPI; isNew: boolean; onClose: () => void; onSave: (k: KPI) => void; onDelete: (id: string) => void }) {
  const [form, setForm] = useState(kpi)
  const canSave = form.name.trim().length > 0 && form.target > 0
  return <div className="modal-backdrop" onMouseDown={onClose}><div className="modal" onMouseDown={e => e.stopPropagation()}>
    <div className="modal-head"><div><h2>{isNew ? 'KPI新規作成' : 'KPI編集'}</h2><p>コンソーシアム共通指標</p></div><button onClick={onClose}>×</button></div>
    <div className="form-grid">
      <label className="full">KPI名<input value={form.name} placeholder="例：優先企業ヒアリング" onChange={e => setForm({ ...form, name: e.target.value })} /></label>
      <label>担当会社<select value={form.owner} onChange={e => setForm({ ...form, owner: e.target.value as Company })}>{companies.map(c => <option key={c}>{c}</option>)}</select></label>
      <label>期限<input type="date" value={form.dueDate} onChange={e => setForm({ ...form, dueDate: e.target.value })} /></label>
      <label>実績<input type="number" min="0" value={form.actual} onChange={e => setForm({ ...form, actual: Number(e.target.value) })} /></label>
      <label>目標<input type="number" min="1" value={form.target} onChange={e => setForm({ ...form, target: Number(e.target.value) })} /></label>
      <label>単位<input value={form.unit} placeholder="社・件・点 など" onChange={e => setForm({ ...form, unit: e.target.value })} /></label>
    </div>
    <div className="modal-actions">
      {!isNew && <button className="ghost danger" onClick={() => onDelete(form.id)}><Trash2 size={16} />削除</button>}
      <div className="spacer" />
      <button className="ghost" onClick={onClose}>キャンセル</button>
      <button className="primary" disabled={!canSave} onClick={() => onSave(form)}><Save size={16} />{isNew ? '作成' : '保存'}</button>
    </div>
  </div></div>
}

const fromTaskRow = (r: any): Task => ({ id: r.id, title: r.title, company: r.company, owner: r.owner, dueDate: r.due_date, status: r.status, progress: r.progress, priority: r.priority, kpiId: r.kpi_id ?? undefined, deliverable: r.deliverable, notes: r.notes, updatedAt: r.updated_at })
const toTaskRow = (t: Task) => ({ id: t.id, title: t.title, company: t.company, owner: t.owner, due_date: t.dueDate, status: t.status, progress: t.progress, priority: t.priority, kpi_id: t.kpiId ?? null, deliverable: t.deliverable, notes: t.notes, updated_at: t.updatedAt })
const fromKpiRow = (r: any): KPI => ({ id: r.id, name: r.name, owner: r.owner, target: r.target, actual: r.actual, unit: r.unit, dueDate: r.due_date })
const toKpiRow = (k: KPI) => ({ id: k.id, name: k.name, owner: k.owner, target: k.target, actual: k.actual, unit: k.unit, due_date: k.dueDate })
const fromLogRow = (r: any): UpdateLog => ({ id: r.id, taskId: r.task_id, company: r.company, author: r.author, message: r.message, createdAt: r.created_at })
const toLogRow = (l: UpdateLog) => ({ id: l.id, task_id: l.taskId, company: l.company, author: l.author, message: l.message, created_at: l.createdAt })

export default App
