import { useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from './supabase'
import { isOwnerOrAdmin, levelFor, type Bundle } from './project'

/** What a shot can point at, chosen from the lists that already exist. The database table is `shot_picks` (migration 0075). */
export type PickKind = 'location' | 'cast' | 'mood' | 'prop' | 'gear' | 'look'
export type ShotPicks = Partial<Record<PickKind, string[]>>

export function useShotPicks(pid: string | undefined) {
  return useQuery({
    queryKey: ['shot-picks', pid],
    enabled: Boolean(pid),
    refetchInterval: 20_000,
    queryFn: async () => {
      const { data, error } = await supabase.from('shot_picks').select('shot_id, kind, ref_id').eq('project_id', pid!)
      if (error) throw error
      const byShot = new Map<string, ShotPicks>()
      for (const r of data as { shot_id: string; kind: PickKind; ref_id: string }[]) {
        const p = byShot.get(r.shot_id) ?? {}
        p[r.kind] = [...(p[r.kind] ?? []), r.ref_id]
        byShot.set(r.shot_id, p)
      }
      return byShot
    },
  })
}

/** Mirrors `can_pick_for_shot` in the database (which is what really decides): Direction picks locations, cast and mood boards; Camera gear; Art props; and
 *  whoever edits the department's own page picks its props, gear or looks. Owner and admins pick everything. */
export function canPickFor(b: Bundle, kind: PickKind): boolean {
  if (isOwnerOrAdmin(b)) return true
  const tag = kind === 'location' || kind === 'cast' || kind === 'mood' ? 'direction' : kind === 'gear' ? 'camera' : kind === 'prop' ? 'art' : null
  if (tag && b.myLinks.some((l) => {
    if (!(l.is_hod || l.can_edit)) return false
    const t = b.teams.find((x) => x.id === l.team_id)
    return t?.role_tag === tag && b.access.some((a) => a.team_id === l.team_id && a.section === 'shots' && a.level === 'edit')
  })) return true
  if (kind === 'prop') return levelFor(b, 'props') === 'edit'
  if (kind === 'gear') return levelFor(b, 'equipment') === 'edit'
  if (kind === 'look') return levelFor(b, 'makeup_hair') === 'edit'
  return false
}

/** Save a shot's whole list of one kind: removes what is no longer in it, adds what is new. An empty list returns the shot to showing its scene's items. */
export function useSetPicks(pid: string) {
  const qc = useQueryClient()
  return async (shotId: string, kind: PickKind, before: string[], after: string[]) => {
    const gone = before.filter((x) => !after.includes(x)), added = after.filter((x) => !before.includes(x))
    if (gone.length) { const { error } = await supabase.from('shot_picks').delete().eq('shot_id', shotId).eq('kind', kind).in('ref_id', gone); if (error) throw error }
    if (added.length) { const { error } = await supabase.from('shot_picks').insert(added.map((ref_id) => ({ project_id: pid, shot_id: shotId, kind, ref_id }))); if (error) throw error }
    await qc.invalidateQueries({ queryKey: ['shot-picks', pid] })
  }
}
