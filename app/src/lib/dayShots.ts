import { useQuery } from '@tanstack/react-query'
import { supabase } from './supabase'
import { shotLabel, type Shot, type ShotStatus } from './shots'
import type { Scene } from './types'

/**
 * Pickups and extra shots: shots that belong to ONE shoot day. A pickup copies a shot and adds text to its number (12A-hand insert).
 * An extra shot is from any scene, with a typed number. They live apart from the shot list, so no other screen or shot number changes.
 */
export interface DayShot {
  id: string; project_id: string; day_id: string; scene_id: string; parent_shot_id: string | null; kind: 'pickup' | 'extra'; label: string; position: number
  status: ShotStatus; description: string; size: string; shot_type: string; lens: string; movement: string; action: string; silent: boolean; notes: string
  minutes: number | null; ok_take: string; report_comment: string; created_by: string | null; created_at: string
}

/** What a pickup copies from the shot it is a pickup of. */
export const COPY_FIELDS = ['description', 'size', 'shot_type', 'lens', 'movement', 'action', 'silent', 'notes', 'minutes'] as const
export const EDIT_FIELDS = COPY_FIELDS
export type DayShotDraft = Pick<DayShot, (typeof COPY_FIELDS)[number]>
export const emptyDayShot = (): DayShotDraft => ({ description: '', size: '', shot_type: '', lens: '', movement: '', action: '', silent: false, notes: '', minutes: null })
export const copyOfShot = (s: Shot): DayShotDraft => ({ description: s.description, size: s.size, shot_type: s.shot_type, lens: s.lens, movement: s.movement, action: s.action, silent: s.silent, notes: s.notes, minutes: s.minutes })

/** `fast` is for the call sheet and the camera report: a pickup added by Direction shows up within seconds. */
export function useDayShots(pid: string | undefined, fast = true, enabled = true) {
  return useQuery({
    queryKey: ['day-shots', pid], enabled: Boolean(pid) && enabled, refetchInterval: fast ? 5_000 : 30_000, retry: 1,
    queryFn: async () => {
      const { data, error } = await supabase.from('day_shots').select('*').eq('project_id', pid!)
      if (error) throw error
      return (data as DayShot[]).sort((a, b) => a.position - b.position || a.created_at.localeCompare(b.created_at))
    },
  })
}

/** The number shown for each pickup or extra shot: the parent's number, a hyphen and the typed text; an extra shot shows what was typed. */
export function dayShotLabels(list: DayShot[], shots: Shot[], scenes: Scene[]): Map<string, string> {
  const active = scenes.filter((s) => s.status === 'active')
  const out = new Map<string, string>()
  for (const d of list) {
    if (d.kind === 'extra' || !d.parent_shot_id) { out.set(d.id, d.label); continue }
    const parent = shots.find((x) => x.id === d.parent_shot_id)
    const sc = active.find((x) => x.id === d.scene_id)
    if (!parent || !sc) { out.set(d.id, d.label); continue }
    out.set(d.id, `${shotLabel(sc, active.indexOf(sc), shots.filter((x) => x.scene_id === sc.id).findIndex((x) => x.id === parent.id) + 1)}-${d.label}`)
  }
  return out
}
