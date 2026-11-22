import { useQuery } from '@tanstack/react-query'
import { supabase } from './supabase'
import { isOwnerOrAdmin, levelFor, type Bundle } from './project'
import type { Scene, Team } from './types'

/** A prop belongs to the whole film (not to a block). Art owns the table. */
export interface Prop {
  id: string; project_id: string; team_id: string; name: string; description: string; quantity: number
  all_scenes: boolean; notes: string; created_at: string; updated_at: string
}

export function useProps(pid: string | undefined) {
  return useQuery({
    queryKey: ['props', pid],
    enabled: Boolean(pid),
    refetchInterval: 30_000,
    staleTime: 0,
    queryFn: async () => {
      const [p, l] = await Promise.all([
        supabase.from('props').select('*').eq('project_id', pid!),
        supabase.from('prop_scenes').select('prop_id, scene_id').eq('project_id', pid!),
      ])
      if (p.error) throw p.error
      if (l.error) throw l.error
      const props = (p.data as Prop[]).sort((a, b) => a.name.localeCompare(b.name))
      const links = new Map<string, string[]>()
      for (const x of l.data as { prop_id: string; scene_id: string }[]) links.set(x.prop_id, [...(links.get(x.prop_id) ?? []), x.scene_id])
      return { props, links }
    },
  })
}

/** Props are edited by the owning department's editors (Art by default). Owner and admins always. */
export function canEditPropsFor(b: Bundle, teamId: string): boolean {
  if (isOwnerOrAdmin(b)) return true
  return b.myLinks.some((l) => l.team_id === teamId && (l.is_hod || l.can_edit) && b.access.find((a) => a.team_id === teamId && a.section === 'props')?.level === 'edit')
}
export const teamsIEditProps = (b: Bundle): Team[] => b.teams.filter((t) => canEditPropsFor(b, t.id))
export const canSeeProps = (b: Bundle) => levelFor(b, 'props') !== 'none'

/** "12  INT. KITCHEN - DAY" for every scene, in script order. */
export function sceneChoices(scenes: Scene[]): { id: string; label: string }[] {
  return scenes.map((s, i) => ({ id: s.id, label: `${s.display_number ?? i + 1}  ${s.heading || 'No heading'}` }))
}

/** How a thing's scenes read in a list: All scenes, a count, or nothing. */
export function scenesText(allScenes: boolean, ids: string[]): string {
  return allScenes ? 'All scenes' : ids.length === 0 ? '' : ids.length === 1 ? '1 scene' : `${ids.length} scenes`
}
