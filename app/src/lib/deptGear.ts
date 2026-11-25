import { useQuery } from '@tanstack/react-query'
import { supabase } from './supabase'
import { isOwnerOrAdmin, type Bundle } from './project'
import type { SectionKey } from './types'

/**
 * The gear lists of the Camera and Lighting and grip sections: their own table (`dept_gear_items`, not Props and not the shared Gear page),
 * kept per schedule block, linked to scenes (or All scenes). The `section` column says which list a row is in. No costs.
 */
export type GearSection = 'camera' | 'lighting'
export interface GearItem {
  id: string; project_id: string; schedule_id: string; section: GearSection; name: string; quantity: number; category: string
  size_rating: string; serial_no: string; supplier: string; prep_date: string | null; return_date: string | null
  out_done: boolean; in_done: boolean; all_scenes: boolean; notes: string; created_at: string; updated_at: string
}

export const GEAR_INFO: Record<GearSection, { title: string; path: string; categories: string[]; noun: string }> = {
  camera: { title: 'Gear checklist', path: 'camera', noun: 'camera gear', categories: ['Camera bodies', 'Lenses', 'Support', 'Monitoring', 'Focus and control', 'Power', 'Media and storage', 'Other'] },
  lighting: { title: 'Gear list', path: 'lighting', noun: 'lighting and grip gear', categories: ['Fixtures', 'Control and dimming', 'Distribution and cable', 'Power sources', 'Grip', 'Other'] },
}

export function useDeptGear(pid: string | undefined, section: GearSection, enabled = true) {
  return useQuery({
    queryKey: ['dept-gear', pid, section],
    enabled: Boolean(pid) && enabled,
    refetchInterval: 20_000,
    queryFn: async () => {
      const [i, l] = await Promise.all([
        supabase.from('dept_gear_items').select('*').eq('project_id', pid!).eq('section', section),
        supabase.from('dept_gear_scenes').select('item_id, scene_id').eq('project_id', pid!),
      ])
      if (i.error) throw i.error
      if (l.error) throw l.error
      const items = (i.data as GearItem[]).sort((a, b) => a.name.localeCompare(b.name))
      const ids = new Set(items.map((x) => x.id))
      const links = new Map<string, string[]>()
      for (const x of l.data as { item_id: string; scene_id: string }[]) if (ids.has(x.item_id)) links.set(x.item_id, [...(links.get(x.item_id) ?? []), x.scene_id])
      return { items, links }
    },
  })
}

/** Edit access to a section's rows: the owner and admins, or a head (or Read, Write person) of a team with edit level on that section. */
export function canEditDept(b: Bundle, section: SectionKey): boolean {
  if (isOwnerOrAdmin(b)) return true
  return b.myLinks.some((l) => (l.is_hod || l.can_edit) && b.access.find((a) => a.team_id === l.team_id && a.section === section)?.level === 'edit')
}
