import { useQuery } from '@tanstack/react-query'
import { supabase } from './supabase'
import { isOwnerOrAdmin, levelFor, type Bundle } from './project'
import type { Team } from './types'

/**
 * Continuity: pictures kept so the next shot can match the last one. An entry has one or more pictures, one or more scenes
 * (or All scenes) and one department. Every team reads; the department's editors, the owner and admins change an entry.
 */
export interface ContEntry {
  id: string; project_id: string; team_id: string; title: string; notes: string; all_scenes: boolean; created_at: string; updated_at: string
}
export interface ContImage { id: string; entry_id: string; project_id: string; path: string; bytes: number; caption: string; position: number }
export interface ContinuityData { entries: ContEntry[]; scenes: Map<string, string[]>; images: Map<string, ContImage[]> }
export const EMPTY_CONTINUITY: ContinuityData = { entries: [], scenes: new Map(), images: new Map() }
export const CONT_BUCKET = 'continuity'

export function useContinuity(pid: string | undefined, enabled = true) {
  return useQuery({
    queryKey: ['continuity', pid],
    enabled: Boolean(pid) && enabled,
    refetchInterval: 30_000,
    staleTime: 0,
    queryFn: async (): Promise<ContinuityData> => {
      const [e, s, i] = await Promise.all([
        supabase.from('continuity_entries').select('*').eq('project_id', pid!),
        supabase.from('continuity_entry_scenes').select('entry_id, scene_id').eq('project_id', pid!),
        supabase.from('continuity_images').select('*').eq('project_id', pid!),
      ])
      if (e.error) throw e.error
      if (s.error) throw s.error
      if (i.error) throw i.error
      const entries = (e.data as ContEntry[]).sort((a, z) => z.created_at.localeCompare(a.created_at))
      const scenes = new Map<string, string[]>()
      for (const x of s.data as { entry_id: string; scene_id: string }[]) scenes.set(x.entry_id, [...(scenes.get(x.entry_id) ?? []), x.scene_id])
      const images = new Map<string, ContImage[]>()
      for (const x of (i.data as ContImage[]).sort((a, z) => a.position - z.position)) images.set(x.entry_id, [...(images.get(x.entry_id) ?? []), x])
      return { entries, scenes, images }
    },
  })
}

/** An entry is changed by the editors of its department (edit level plus head or Read, Write). Owner and admins always. */
export function canEditEntryFor(b: Bundle, teamId: string): boolean {
  if (isOwnerOrAdmin(b)) return true
  return b.myLinks.some((l) => l.team_id === teamId && (l.is_hod || l.can_edit) && b.access.find((a) => a.team_id === teamId && a.section === 'continuity')?.level === 'edit')
}
export const teamsIEditContinuity = (b: Bundle): Team[] => b.teams.filter((t) => canEditEntryFor(b, t.id))
export const canSeeContinuity = (b: Bundle) => levelFor(b, 'continuity') !== 'none'
/** The department a new entry starts with: the first team the person edits for. */
export const defaultEntryTeam = (mine: Team[]): string => mine[0]?.id ?? ''

export const entryLinked = (e: Pick<ContEntry, 'all_scenes'>, sceneIds: string[] | undefined, sceneId: string) => e.all_scenes || (sceneIds ?? []).includes(sceneId)
/** The entries that apply to one scene: ticked for it, or All scenes. */
export function entriesForScene(d: ContinuityData, sceneId: string): ContEntry[] {
  return d.entries.filter((e) => entryLinked(e, d.scenes.get(e.id), sceneId))
}
/** "Hair, scenes 3 and 5" style text is built by the pages; this is the department-name lookup with a safe fallback. */
export const teamName = (teams: Team[], id: string) => teams.find((t) => t.id === id)?.name ?? 'Department'

// ---- pictures
export function useContUrls(paths: string[]) {
  const key = [...paths].sort().join('|')
  return useQuery({
    queryKey: ['continuity-signed', key],
    enabled: paths.length > 0,
    staleTime: 45 * 60 * 1000,
    queryFn: async () => {
      const { data, error } = await supabase.storage.from(CONT_BUCKET).createSignedUrls(paths, 3600)
      if (error) throw error
      return new Map(data.map((d) => [d.path ?? '', d.signedUrl ?? '']))
    },
  })
}
export async function uploadContImage(pid: string, entryId: string, blob: Blob): Promise<string> {
  const path = `${pid}/${entryId}/${crypto.randomUUID()}.jpg`
  const { error } = await supabase.storage.from(CONT_BUCKET).upload(path, blob, { contentType: 'image/jpeg', upsert: false })
  if (error) throw error
  return path
}
export async function removeContFiles(paths: string[]) {
  if (paths.length) await supabase.storage.from(CONT_BUCKET).remove(paths)
}
/** Delete every file under a folder of the bucket (a project, or one entry). */
export async function removeContFolder(prefix: string): Promise<void> {
  const { data } = await supabase.storage.from(CONT_BUCKET).list(prefix, { limit: 1000 })
  const files = (data ?? []).filter((x) => x.id).map((x) => `${prefix}/${x.name}`)
  const dirs = (data ?? []).filter((x) => !x.id).map((x) => `${prefix}/${x.name}`)
  if (files.length) await supabase.storage.from(CONT_BUCKET).remove(files)
  for (const d of dirs) await removeContFolder(d)
}
