import { useQuery } from '@tanstack/react-query'
import { supabase } from './supabase'

/** The Camera section: the camera report (a header per roll, one row per take) and camera tests (one row per test, clips inside). */
export interface CameraReport {
  id: string; project_id: string; sheet_no: string; report_date: string | null; dop: string; camera: string; roll: string; body: string; codec: string
  frame_rate: string; shutter: string; iso: string; white_balance: string; ac1: string; ac2: string; look_lut: string; notes: string; created_at: string; updated_at: string
}
export interface Take {
  id: string; report_id: string; project_id: string; scene_id: string | null; shot_id: string | null; day_shot_id: string | null; shot_label: string; slate: string; take: string; lens: string; t_stop: string; filter: string; nd: string
  iso: string; shutter: string; white_balance: string; tc_in: string; tc_out: string; focus_distance: string; sound_roll: string
  circled: boolean; no_good: boolean; notes: string; position: number
}
export interface CameraTest {
  id: string; project_id: string; camera: string; body: string; test_date: string | null; venue: string; tested_by: string; test_types: string[]
  iso: string; white_balance: string; frame_rate: string; shutter: string; codec: string; result: '' | 'pass' | 'fail'; notes: string; created_at: string; updated_at: string
}
export interface TestClip { id: string; test_id: string; project_id: string; clip: string; lens: string; t_stop: string; nd: string; subject: string; result: '' | 'pass' | 'fail'; notes: string; position: number }

export const CAMERA_LETTERS = ['A', 'B', 'C', 'D']
export const TEST_TYPES = ['Lens', 'Exposure', 'Skin tone', 'Look / LUT', 'Flicker', 'Back focus', 'Dynamic range', 'Low light', 'Lens breathing', 'Card write speed', 'Battery', 'Monitor and outputs', 'Sensor dust', 'Other']
export const RESULT_LABEL = { '': 'Not tested', pass: 'Pass', fail: 'Fail' } as const

export interface CameraData { reports: CameraReport[]; takes: Map<string, Take[]> }
export function useCameraReports(pid: string | undefined, enabled = true) {
  return useQuery({
    queryKey: ['camera-reports', pid],
    enabled: Boolean(pid) && enabled,
    refetchInterval: 30_000,
    queryFn: async (): Promise<CameraData> => {
      const [r, t] = await Promise.all([
        supabase.from('camera_reports').select('*').eq('project_id', pid!),
        supabase.from('camera_report_takes').select('*').eq('project_id', pid!),
      ])
      if (r.error) throw r.error
      if (t.error) throw t.error
      const reports = (r.data as CameraReport[]).sort((a, b) => (b.report_date ?? '').localeCompare(a.report_date ?? '') || b.created_at.localeCompare(a.created_at))
      const takes = new Map<string, Take[]>()
      for (const x of (t.data as Take[]).sort((a, b) => a.position - b.position)) takes.set(x.report_id, [...(takes.get(x.report_id) ?? []), x])
      return { reports, takes }
    },
  })
}

export interface TestData { tests: CameraTest[]; clips: Map<string, TestClip[]> }
export function useCameraTests(pid: string | undefined, enabled = true) {
  return useQuery({
    queryKey: ['camera-tests', pid],
    enabled: Boolean(pid) && enabled,
    refetchInterval: 30_000,
    queryFn: async (): Promise<TestData> => {
      const [r, c] = await Promise.all([
        supabase.from('camera_tests').select('*').eq('project_id', pid!),
        supabase.from('camera_test_clips').select('*').eq('project_id', pid!),
      ])
      if (r.error) throw r.error
      if (c.error) throw c.error
      const tests = (r.data as CameraTest[]).sort((a, b) => (b.test_date ?? '').localeCompare(a.test_date ?? '') || b.created_at.localeCompare(a.created_at))
      const clips = new Map<string, TestClip[]>()
      for (const x of (c.data as TestClip[]).sort((a, b) => a.position - b.position)) clips.set(x.test_id, [...(clips.get(x.test_id) ?? []), x])
      return { tests, clips }
    },
  })
}

/** The takes of one scene, with the roll each belongs to, oldest roll first (for the Camera tab in a shot). */
export function takesForScene(d: CameraData | undefined, sceneId: string): { report: CameraReport; takes: Take[] }[] {
  if (!d) return []
  return [...d.reports].reverse()
    .map((report) => ({ report, takes: (d.takes.get(report.id) ?? []).filter((t) => t.scene_id === sceneId) }))
    .filter((g) => g.takes.length > 0)
}

/** A take counts as filled in when it has anything beyond its scene. */
export const takeCount = (groups: { takes: Take[] }[]) => groups.reduce((n, g) => n + g.takes.length, 0)

/** The key of the shot a take names: a normal shot, a pickup or extra shot ('d:' and its id), or '' for none. */
export const takeShotKey = (t: { shot_id: string | null; day_shot_id: string | null }) => (t.day_shot_id ? 'd:' + t.day_shot_id : t.shot_id ?? '')

/**
 * The take number to start from when a shot is picked: 1 for a shot with no takes yet, otherwise one more than its highest take,
 * counting every roll of the project. Takes that hold no number are ignored.
 */
export function nextTakeFor(existing: string[]): string {
  let top = 0
  for (const t of existing) {
    const m = /(\d+)/.exec(String(t ?? ''))
    if (m) top = Math.max(top, Number(m[1]))
  }
  return String(top + 1)
}
