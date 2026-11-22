import { useQuery } from '@tanstack/react-query'
import { supabase } from './supabase'
import { levelFor, type Bundle } from './project'
import type { Element } from './fountain'

/**
 * The breakdown sheet is one table with a row per scene (breakdown_scenes), owned by Direction. The scene, location and cast columns
 * are worked out from the other tables on the screen; every other column is a plain text paragraph that Direction types.
 */
export interface BScene {
  scene_id: string; project_id: string; location: string; story_date: string; day_night: string; synopsis: string; notes: string
  extras: string; camera: string; props_text: string; wardrobe: string; hair_makeup: string; sound: string; special_effects: string; vfx: string
  updated_by: string | null; updated_at: string
}
export type TextColumn = 'story_date' | 'day_night' | 'synopsis' | 'notes' | 'extras' | 'camera' | 'props_text' | 'wardrobe' | 'hair_makeup' | 'sound' | 'special_effects' | 'vfx'
export const TEXT_COLUMNS: { key: TextColumn; label: string; wide?: boolean }[] = [
  { key: 'story_date', label: 'Story date' },
  { key: 'day_night', label: 'Day or night' },
  { key: 'synopsis', label: 'Synopsis', wide: true },
  { key: 'camera', label: 'Camera' },
  { key: 'extras', label: 'Extras' },
  { key: 'props_text', label: 'Props' },
  { key: 'wardrobe', label: 'Wardrobe' },
  { key: 'hair_makeup', label: 'Hair and make-up' },
  { key: 'sound', label: 'Sound' },
  { key: 'special_effects', label: 'Special effects' },
  { key: 'vfx', label: 'VFX' },
  { key: 'notes', label: 'Notes', wide: true },
]

export function useBreakdown(pid: string | undefined) {
  return useQuery({
    queryKey: ['breakdown', pid],
    enabled: Boolean(pid),
    refetchInterval: 20_000,
    staleTime: 0,   // who may see which rows changes while someone is away (for example a cast member given All scenes)
    queryFn: async () => {
      const { data, error } = await supabase.from('breakdown_scenes').select('*').eq('project_id', pid!)
      if (error) throw error
      return { forms: new Map((data as BScene[]).map((f) => [f.scene_id, f])) }
    },
  })
}

/** Only authorised Direction members edit the breakdown: the Direction head, or someone the head gave Read, Write. Owner and admins always. The database enforces it. */
export function canEditBreakdown(b: Bundle): boolean {
  return levelFor(b, 'breakdown') === 'edit'
}

/** Has anyone written anything on the breakdown yet? */
export function hasBreakdownText(forms: Map<string, BScene>): boolean {
  for (const f of forms.values()) {
    if (TEXT_COLUMNS.some((c) => (f[c.key] ?? '').trim() !== '')) return true
  }
  return false
}

const titleCase = (s: string) => s.toLowerCase().replace(/(^|[\s'-])([a-z])/g, (_, p, c) => p + c.toUpperCase())

/** The speaking characters in a scene's elements, in order of first appearance: "ANNA (V.O.)" and "ANNA" are one person. */
export function detectCast(elements: Element[]): string[] {
  const seen = new Map<string, string>()
  for (const e of elements) {
    if (e.kind !== 'character') continue
    const name = e.text.replace(/\(.*?\)/g, '').replace(/\^$/, '').replace(/\s+/g, ' ').trim()
    if (!name) continue
    const key = name.toUpperCase()
    if (!seen.has(key)) seen.set(key, titleCase(name))
  }
  return [...seen.values()]
}
