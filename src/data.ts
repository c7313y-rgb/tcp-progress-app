import type { KPI, Task } from './types'

export const initialKpis: KPI[] = [
  { id: 'k1', name: '拠点事業計画・学校ニーズ整理', owner: 'NOLTY/Edutex', target: 4, actual: 1, unit: '拠点', dueDate: '2026-08-31' },
  { id: 'k2', name: '優先企業ヒアリング', owner: 'JTB', target: 20, actual: 3, unit: '社', dueDate: '2026-10-31' },
  { id: 'k3', name: '代替候補企業リスト', owner: '朝日新聞社', target: 20, actual: 8, unit: '社', dueDate: '2026-08-20' },
  { id: 'k4', name: '空間・設備支援メニュー', owner: 'イトーキ', target: 10, actual: 2, unit: '案', dueDate: '2026-09-30' },
  { id: 'k5', name: 'TCP制度設計成果物', owner: 'JTB', target: 4, actual: 1, unit: '点', dueDate: '2026-11-30' },
  { id: 'k6', name: 'KPI・DB雛形', owner: 'NOLTY/Edutex', target: 2, actual: 1, unit: '点', dueDate: '2026-11-15' },
]

export const initialTasks: Task[] = [
  { id: 't1', title: '統括責任者・副責任者の確定', company: 'JTB', owner: '未設定', dueDate: '2026-07-15', status: '進行中', progress: 60, priority: '最重要', deliverable: '責任者一覧・PM実績', notes: '氏名、部署、PM実績を提案書へ反映', updatedAt: new Date().toISOString() },
  { id: 't2', title: '仕様10相当の類似実績整理', company: 'JTB', owner: '未設定', dueDate: '2026-07-16', status: 'レビュー中', progress: 75, priority: '高', deliverable: '実績証明一覧', notes: '案件名、発注者、金額、役割を確定', updatedAt: new Date().toISOString() },
  { id: 't3', title: '拠点環境制約表の作成', company: 'イトーキ', owner: '未設定', dueDate: '2026-08-31', status: '未着手', progress: 10, priority: '中', kpiId: 'k4', deliverable: '4拠点環境制約表', notes: '設備・空間条件と改善余地を整理', updatedAt: new Date().toISOString() },
  { id: 't4', title: '学校ニーズ整理シート作成', company: 'NOLTY/Edutex', owner: '未設定', dueDate: '2026-08-31', status: '進行中', progress: 35, priority: '高', kpiId: 'k1', deliverable: '拠点別整理シート', notes: '教員負担、教育OS、KPI観点を統合', updatedAt: new Date().toISOString() },
  { id: 't5', title: 'KPI定義・DB雛形作成', company: 'NOLTY/Edutex', owner: '未設定', dueDate: '2026-11-15', status: '進行中', progress: 45, priority: '高', kpiId: 'k6', deliverable: 'KPI定義書・DB雛形', notes: '投入・活動・成果の3階層で設計', updatedAt: new Date().toISOString() },
  { id: 't6', title: '優先20社・代替20社の候補整理', company: '朝日新聞社', owner: '未設定', dueDate: '2026-08-20', status: '進行中', progress: 40, priority: '中', kpiId: 'k3', deliverable: '候補企業リスト', notes: '接点保有者・面談設定者まで記載', updatedAt: new Date().toISOString() },
  { id: 't7', title: 'ヒアリング質問票・記録様式', company: 'JTB', owner: '未設定', dueDate: '2026-08-10', status: 'レビュー中', progress: 80, priority: '高', kpiId: 'k2', deliverable: '質問票・記録フォーマット', notes: '連携可能性判定基準を含む', updatedAt: new Date().toISOString() },
  { id: 't8', title: 'TCP会則・参画規程・運営フロー', company: 'JTB', owner: '未設定', dueDate: '2026-11-30', status: '未着手', progress: 5, priority: '高', kpiId: 'k5', deliverable: '会則・規程雛形', notes: 'R9年度の試行運用に接続できる粒度', updatedAt: new Date().toISOString() },
]
