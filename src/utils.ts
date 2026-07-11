import type { Backup, KPI, Task, UpdateLog } from './types'

const BOM = '﻿'

export function downloadFile(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

function csvCell(v: unknown): string {
  const s = v === null || v === undefined ? '' : String(v)
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

function toCsv(headers: string[], rows: unknown[][]): string {
  const lines = [headers, ...rows].map(r => r.map(csvCell).join(','))
  return BOM + lines.join('\r\n')
}

const stamp = () => new Date().toISOString().slice(0, 10)

export function exportTasksCsv(tasks: Task[], kpis: KPI[]) {
  const kpiName = (id?: string) => kpis.find(k => k.id === id)?.name ?? ''
  const headers = ['業務名', '会社', '担当者', '期限', '状態', '進捗率(%)', '優先度', '関連KPI', '成果物', 'メモ', '最終更新']
  const rows = tasks.map(t => [
    t.title, t.company, t.owner, t.dueDate, t.status, t.progress, t.priority,
    kpiName(t.kpiId), t.deliverable, t.notes,
    new Date(t.updatedAt).toLocaleString('ja-JP'),
  ])
  downloadFile(`TCP_業務一覧_${stamp()}.csv`, toCsv(headers, rows), 'text/csv;charset=utf-8')
}

export function exportKpisCsv(kpis: KPI[]) {
  const headers = ['KPI名', '担当会社', '実績', '目標', '単位', '達成率(%)', '期限']
  const rows = kpis.map(k => [
    k.name, k.owner, k.actual, k.target, k.unit,
    Math.round((k.actual / (k.target || 1)) * 100), k.dueDate,
  ])
  downloadFile(`TCP_KPI一覧_${stamp()}.csv`, toCsv(headers, rows), 'text/csv;charset=utf-8')
}

export function exportBackup(tasks: Task[], kpis: KPI[], logs: UpdateLog[]) {
  const backup: Backup = { version: 1, exportedAt: new Date().toISOString(), tasks, kpis, logs }
  downloadFile(`TCP_バックアップ_${stamp()}.json`, JSON.stringify(backup, null, 2), 'application/json')
}

export function parseBackup(text: string): Backup {
  const data = JSON.parse(text) as Backup
  if (!Array.isArray(data.tasks) || !Array.isArray(data.kpis)) {
    throw new Error('形式が正しくありません（tasks / kpis が見つかりません）')
  }
  return { version: data.version ?? 1, exportedAt: data.exportedAt ?? '', tasks: data.tasks, kpis: data.kpis, logs: Array.isArray(data.logs) ? data.logs : [] }
}

export function daysUntil(dateStr: string): number {
  const today = new Date(); today.setHours(0, 0, 0, 0)
  const due = new Date(dateStr); due.setHours(0, 0, 0, 0)
  return Math.round((due.getTime() - today.getTime()) / 86400000)
}
