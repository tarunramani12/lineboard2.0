import { useQuery } from '@tanstack/react-query'
import { zipSync, strToU8 } from 'fflate'
import { supabase } from './supabase'
import { STATUS_TEXT, type ShotStatus } from './shots'

/** The progress report: one row per wrapped shoot day, with a line for every shot of that day (frozen when the day was wrapped). */
export interface ProgressReport {
  id: string; project_id: string; schedule_id: string; day_id: string; report_date: string
  general_call: string; wrap_time: string; notes: string; wrapped_at: string; wrapped_by: string | null
}
export interface ProgressTake { take: string; slate: string; ok: boolean; ng: boolean; notes: string; roll: string; camera: string; lens: string; t_stop: string; tc_in: string; tc_out: string; sound_roll: string }
export interface ProgressShot {
  id: string; report_id: string; shot_id: string | null; scene_id: string | null; position: number; label: string; scene_label: string
  outcome: ShotStatus; description: string; size: string; ok_take: string; comment: string; takes: ProgressTake[]
  /** A pickup or extra shot of that day (its label is the number with the added text). */
  is_pickup?: boolean; day_shot_id?: string | null
}
export interface ProgressData { reports: ProgressReport[]; shots: Map<string, ProgressShot[]> }

export async function fetchProgress(pid: string): Promise<ProgressData> {
  const [r, s] = await Promise.all([
    supabase.from('progress_reports').select('*').eq('project_id', pid),
    supabase.from('progress_report_shots').select('*').eq('project_id', pid),
  ])
  if (r.error) throw r.error
  if (s.error) throw s.error
  const reports = (r.data as ProgressReport[]).sort((a, b) => a.report_date.localeCompare(b.report_date))
  const shots = new Map<string, ProgressShot[]>()
  for (const x of (s.data as ProgressShot[]).sort((a, b) => a.position - b.position)) shots.set(x.report_id, [...(shots.get(x.report_id) ?? []), x])
  return { reports, shots }
}

export function useProgressReports(pid: string | undefined, enabled = true) {
  return useQuery({ queryKey: ['progress', pid], enabled: Boolean(pid) && enabled, refetchInterval: 30_000, queryFn: () => fetchProgress(pid!) })
}

/** Gathers what the PDF and CSV need. `scheduleId` limits it to one block; without it the whole project is in. */
export function buildProgressInput(a: {
  project: string; data: ProgressData; schedules: { id: string; name: string }[]; days: { id: string; schedule_id: string; day_date: string }[]
  scenes: ProgressInput['scenes']; scheduleId?: string
}): ProgressInput {
  const sched = new Map(a.schedules.map((s) => [s.id, s.name]))
  const dayNo = new Map<string, number>()
  for (const s of a.schedules) a.days.filter((d) => d.schedule_id === s.id).sort((x, y) => x.day_date.localeCompare(y.day_date)).forEach((d, n) => dayNo.set(d.id, n + 1))
  const reports = a.scheduleId ? a.data.reports.filter((r) => r.schedule_id === a.scheduleId) : a.data.reports
  // the whole project lists its days in date order across the blocks
  return {
    project: a.project, title: a.scheduleId ? sched.get(a.scheduleId) ?? 'Block' : a.schedules.length > 1 ? 'All blocks' : sched.get(a.schedules[0]?.id) ?? 'All blocks',
    reports, shots: a.data.shots, blockOf: (r) => sched.get(r.schedule_id) ?? '', dayNoOf: (r) => dayNo.get(r.day_id) ?? 0, scenes: a.scenes,
  }
}

/** What the PDF and the CSV are made from. */
export interface ProgressInput {
  project: string
  title: string                                   // for example "Block 01" or "All blocks"
  reports: ProgressReport[]
  shots: Map<string, ProgressShot[]>
  blockOf: (r: ProgressReport) => string
  dayNoOf: (r: ProgressReport) => number
  scenes: { id: string; sort_order: number; heading: string; display_number: string | null }[]
  madeAt?: Date
}

/** The progress report for one block: its wrapped days. */
export const reportsOfBlock = (d: ProgressData | undefined, scheduleId: string) => (d?.reports ?? []).filter((r) => r.schedule_id === scheduleId)

export const takeLine = (t: ProgressTake) => `${t.take || '-'}${t.ok ? ' OK' : ''}${t.ng ? ' NG' : ''}`

/** Totals for the strip at the top and the table of days. */
export function dayTotals(shots: ProgressShot[]) {
  const count = (o: ShotStatus) => shots.filter((s) => s.outcome === o).length
  const takes = shots.flatMap((s) => s.takes)
  return {
    done: count('done'), dropped: count('dropped'), skipped: count('skipped'), planned: count('planned'), total: shots.length,
    scenes: new Set(shots.map((s) => s.scene_id)).size, takes: takes.length, ok: takes.filter((t) => t.ok).length, ng: takes.filter((t) => t.ng).length,
    rolls: [...new Set(takes.map((t) => t.roll).filter(Boolean))].join(', '),
  }
}

const q = (v: string | number) => { const s = String(v ?? ''); return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s }

/** The same report as one table: one row per shot per day. */
export function progressCsv(i: ProgressInput): string {
  const head = ['Block', 'Day', 'Date', 'Wrap time', 'Scene', 'Shot', 'Pickup', 'Description', 'Size', 'Status', 'OK take', 'Takes', 'Camera rolls', 'Lens', 'TC in', 'TC out', 'Comment', 'Notes of the day']
  const lines = [head.map(q).join(',')]
  for (const r of i.reports) {
    for (const s of i.shots.get(r.id) ?? []) {
      const t = s.takes
      lines.push([i.blockOf(r), i.dayNoOf(r), r.report_date, r.wrap_time, s.scene_label, s.label, s.is_pickup ? 'Yes' : '', s.description, s.size, STATUS_TEXT[s.outcome], s.ok_take,
        t.map(takeLine).join('; '), [...new Set(t.map((x) => x.roll).filter(Boolean))].join('; '), [...new Set(t.map((x) => x.lens).filter(Boolean))].join('; '),
        t[0]?.tc_in ?? '', t[t.length - 1]?.tc_out ?? '', s.comment, r.notes].map(q).join(','))
    }
  }
  return lines.join('\n') + '\n'
}

export const progressFileName = (project: string) => `${project.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') || 'project'}-progress-report`

/** The zip kept in Files: one PDF and one CSV of the whole project's progress report. */
export async function progressZip(i: ProgressInput): Promise<Uint8Array> {
  const { progressPdf } = await import('./progressReportPdf')
  const pdf = new Uint8Array(await (await progressPdf(i)).arrayBuffer())
  const base = progressFileName(i.project)
  return zipSync({ [`${base}.pdf`]: pdf, [`${base}.csv`]: strToU8('﻿' + progressCsv(i)) })
}

export const PROGRESS_BUCKET = 'progress-reports'
export const progressZipPath = (pid: string) => `${pid}/progress-report.zip`

/** Rebuild the progress report file in Files (called after every wrap and every reopen). */
export async function refreshProgressFile(pid: string, i: ProgressInput) {
  const zip = await progressZip(i)
  const { error } = await supabase.storage.from(PROGRESS_BUCKET).upload(progressZipPath(pid), new Blob([zip as BlobPart], { type: 'application/zip' }), { upsert: true, contentType: 'application/zip' })
  if (error) throw error
}

/** The progress report file in Files: a link to download it and when it was made. */
export function useProgressFile(pid: string | undefined, enabled = true) {
  return useQuery({
    queryKey: ['progress-file', pid], enabled: Boolean(pid) && enabled, refetchInterval: 60_000, retry: 0,
    queryFn: async () => {
      const { data: list, error } = await supabase.storage.from(PROGRESS_BUCKET).list(pid!, { limit: 5 })
      if (error) throw error
      const f = (list ?? []).find((x) => x.name === 'progress-report.zip')
      if (!f) return null
      const { data: url, error: e2 } = await supabase.storage.from(PROGRESS_BUCKET).createSignedUrl(progressZipPath(pid!), 3600, { download: 'progress-report.zip' })
      if (e2) throw e2
      return { url: url.signedUrl, updated: f.updated_at ?? f.created_at ?? null, size: Number((f.metadata as { size?: number } | null)?.size ?? 0) }
    },
  })
}
