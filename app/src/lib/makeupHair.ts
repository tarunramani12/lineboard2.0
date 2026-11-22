import { useQuery } from '@tanstack/react-query'
import { supabase } from './supabase'
import { isOwnerOrAdmin, levelFor, type Bundle } from './project'
import type { Team } from './types'

/**
 * Makeup and hair: a table of looks. A look has pictures, associated cast (people of the project) and associated scenes (or All scenes).
 * The Makeup and hair department owns it; Direction and Production read it.
 */
export interface Look {
  id: string; project_id: string; team_id: string; name: string; description: string; notes: string
  minutes: number | null; all_scenes: boolean; created_at: string; updated_at: string
}
export interface LookPicture { id: string; look_id: string; project_id: string; path: string; bytes: number; caption: string; position: number }
export interface LooksData {
  looks: Look[]
  people: Map<string, string[]>      // look id -> person ids
  scenes: Map<string, string[]>      // look id -> scene ids
  pictures: Map<string, LookPicture[]>
}
export const EMPTY_LOOKS: LooksData = { looks: [], people: new Map(), scenes: new Map(), pictures: new Map() }

export const MAKEUP_BUCKET = 'makeup-hair'

function group<T>(rows: T[], key: (r: T) => string, val: (r: T) => string): Map<string, string[]> {
  const m = new Map<string, string[]>()
  for (const r of rows) m.set(key(r), [...(m.get(key(r)) ?? []), val(r)])
  return m
}

export function useMakeupHair(pid: string | undefined, enabled = true) {
  return useQuery({
    queryKey: ['makeup-hair', pid],
    enabled: Boolean(pid) && enabled,
    refetchInterval: 30_000,
    staleTime: 0,
    queryFn: async (): Promise<LooksData> => {
      const [l, p, s, c] = await Promise.all([
        supabase.from('makeup_hair_looks').select('*').eq('project_id', pid!),
        supabase.from('makeup_hair_look_people').select('look_id, person_id').eq('project_id', pid!),
        supabase.from('makeup_hair_look_scenes').select('look_id, scene_id').eq('project_id', pid!),
        supabase.from('makeup_hair_pictures').select('*').eq('project_id', pid!),
      ])
      if (l.error) throw l.error
      if (p.error) throw p.error
      if (s.error) throw s.error
      if (c.error) throw c.error
      const looks = (l.data as Look[]).sort((a, z) => a.name.localeCompare(z.name))
      const pictures = new Map<string, LookPicture[]>()
      for (const x of (c.data as LookPicture[]).sort((a, z) => a.position - z.position)) pictures.set(x.look_id, [...(pictures.get(x.look_id) ?? []), x])
      return {
        looks,
        people: group(p.data as { look_id: string; person_id: string }[], (r) => r.look_id, (r) => r.person_id),
        scenes: group(s.data as { look_id: string; scene_id: string }[], (r) => r.look_id, (r) => r.scene_id),
        pictures,
      }
    },
  })
}

/** Looks are edited by the owning department's editors (Makeup and hair by default). Owner and admins always. */
export function canEditLooksFor(b: Bundle, teamId: string): boolean {
  if (isOwnerOrAdmin(b)) return true
  return b.myLinks.some((l) => l.team_id === teamId && (l.is_hod || l.can_edit) && b.access.find((a) => a.team_id === teamId && a.section === 'makeup_hair')?.level === 'edit')
}
export const teamsIEditLooks = (b: Bundle): Team[] => b.teams.filter((t) => canEditLooksFor(b, t.id))
export const canSeeLooks = (b: Bundle) => levelFor(b, 'makeup_hair') !== 'none'
/** The team a new look goes to: Makeup and hair when the person edits for it, else their first team. */
export const defaultLookTeam = (mine: Team[]): string => (mine.find((t) => t.name.trim().toLowerCase() === 'makeup and hair') ?? mine[0])?.id ?? ''

export const linkedTo = (look: Pick<Look, 'all_scenes'>, sceneIds: string[] | undefined, sceneId: string) => look.all_scenes || (sceneIds ?? []).includes(sceneId)
export const lookSceneIds = (d: LooksData, id: string) => d.scenes.get(id) ?? []
export const lookPersonIds = (d: LooksData, id: string) => d.people.get(id) ?? []

/** The looks that apply to one scene: ticked for it, or All scenes. */
export function looksForScene(d: LooksData, sceneId: string): Look[] {
  return d.looks.filter((l) => linkedTo(l, d.scenes.get(l.id), sceneId))
}

/** The looks of one actor across some scenes (the scenes of a shoot day). Looks that name no actor are not counted. */
export function looksOfPersonInScenes(d: LooksData, personId: string, sceneIds: string[]): Look[] {
  return d.looks.filter((l) => (d.people.get(l.id) ?? []).includes(personId) && (l.all_scenes || sceneIds.some((s) => (d.scenes.get(l.id) ?? []).includes(s))))
}

/** "45 min", "1 h 15 min", or an empty string when no time is set. */
export function minutesText(m: number | null | undefined): string {
  if (m == null) return ''
  if (m < 60) return `${m} min`
  const h = Math.floor(m / 60), r = m % 60
  return r ? `${h} h ${r} min` : `${h} h`
}

// ---- pictures
export function useLookUrls(paths: string[]) {
  const key = [...paths].sort().join('|')
  return useQuery({
    queryKey: ['makeup-signed', key],
    enabled: paths.length > 0,
    staleTime: 45 * 60 * 1000,
    queryFn: async () => {
      const { data, error } = await supabase.storage.from(MAKEUP_BUCKET).createSignedUrls(paths, 3600)
      if (error) throw error
      return new Map(data.map((d) => [d.path ?? '', d.signedUrl ?? '']))
    },
  })
}
export async function uploadLookPicture(pid: string, lookId: string, blob: Blob): Promise<string> {
  const path = `${pid}/${lookId}/${crypto.randomUUID()}.jpg`
  const { error } = await supabase.storage.from(MAKEUP_BUCKET).upload(path, blob, { contentType: 'image/jpeg', upsert: false })
  if (error) throw error
  return path
}
export async function removeLookFiles(paths: string[]) {
  if (paths.length) await supabase.storage.from(MAKEUP_BUCKET).remove(paths)
}
/** Delete every file under a folder of the bucket (a project, or one look). */
export async function removeLookFolder(prefix: string): Promise<void> {
  const { data } = await supabase.storage.from(MAKEUP_BUCKET).list(prefix, { limit: 1000 })
  const files = (data ?? []).filter((x) => x.id).map((x) => `${prefix}/${x.name}`)
  const dirs = (data ?? []).filter((x) => !x.id).map((x) => `${prefix}/${x.name}`)
  if (files.length) await supabase.storage.from(MAKEUP_BUCKET).remove(files)
  for (const d of dirs) await removeLookFolder(d)
}
