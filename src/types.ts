export type Company = 'JTB' | 'イトーキ' | 'NOLTY/Edutex' | '朝日新聞社'
export type Status = '未着手' | '進行中' | 'レビュー中' | '完了' | '遅延'
export type Priority = '最重要' | '高' | '中' | '低'

export type Task = {
  id: string
  title: string
  company: Company
  owner: string
  dueDate: string
  status: Status
  progress: number
  priority: Priority
  kpiId?: string
  deliverable: string
  notes: string
  updatedAt: string
}

export type KPI = {
  id: string
  name: string
  owner: Company
  target: number
  actual: number
  unit: string
  dueDate: string
}

export type UpdateLog = {
  id: string
  taskId: string
  company: Company
  author: string
  message: string
  createdAt: string
}

export type Backup = {
  version: number
  exportedAt: string
  tasks: Task[]
  kpis: KPI[]
  logs: UpdateLog[]
}

export type AppRole = 'super_admin' | 'company_admin' | 'member' | 'viewer' | 'external_viewer'
export type Profile = { id: string; fullName: string; company: Company; role: AppRole }
