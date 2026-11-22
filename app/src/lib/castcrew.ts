import { useQuery } from '@tanstack/react-query'
import { supabase } from './supabase'
import { isOwnerOrAdmin, levelFor, type Bundle } from './project'
import type { Team } from './types'

export type CrewKind = 'cast' | 'crew'
/** A person on the list. `kind` and `department` are worked out from the team: the Acting team is the cast, every other team is crew. */
export interface CrewRow {
  id: string; project_id: string; team_id: string; name: string; role: string; character: string
  notes: string; account_id: string | null; from_account: boolean; auto: boolean; all_scenes?: boolean
  picture_path?: string | null; picture_bytes?: number
  created_by: string | null; updated_by: string | null; created_at: string; updated_at: string
  kind: CrewKind; department: string
}
export interface CrewContact { row_id: string; project_id: string; phone: string; email: string }
export interface TeamRole { id: string; project_id: string; team_id: string; name: string }

export const isActingTeam = (t: { role_tag?: string | null } | undefined) => t?.role_tag === 'acting'

export function useCastCrew(pid: string | undefined, withContacts: boolean) {
  return useQuery({
    queryKey: ['castcrew', pid, withContacts],
    enabled: Boolean(pid),
    refetchInterval: 30_000,
    queryFn: async () => {
      const [r, t, tr, ps] = await Promise.all([
        supabase.from('cast_crew_rows').select('*').eq('project_id', pid!),
        supabase.from('teams').select('id,name,role_tag').eq('project_id', pid!),
        supabase.from('team_roles').select('*').eq('project_id', pid!),
        supabase.from('person_scenes').select('person_id,scene_id').eq('project_id', pid!),
      ])
      if (r.error) throw r.error
      if (t.error) throw t.error
      if (tr.error) throw tr.error
      if (ps.error) throw ps.error
      const teams = new Map((t.data as { id: string; name: string; role_tag: string | null }[]).map((x) => [x.id, x]))
      let contacts = new Map<string, CrewContact>()
      if (withContacts) {
        const c = await supabase.from('cast_crew_contacts').select('*').eq('project_id', pid!)
        if (c.error) throw c.error
        contacts = new Map((c.data as CrewContact[]).map((x) => [x.row_id, x]))
      }
      const rows: CrewRow[] = (r.data as Omit<CrewRow, 'kind' | 'department'>[]).map((x) => {
        const team = teams.get(x.team_id)
        return { ...x, kind: isActingTeam(team) ? 'cast' as const : 'crew' as const, department: team?.name ?? '' }
      }).sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'cast' ? -1 : 1) || (a.character || a.role || a.name).localeCompare(b.character || b.role || b.name))
      const roles = (tr.data as TeamRole[]).sort((a, b) => a.name.localeCompare(b.name))
      const scenes = new Map<string, string[]>()
      for (const x of ps.data as { person_id: string; scene_id: string }[]) scenes.set(x.person_id, [...(scenes.get(x.person_id) ?? []), x.scene_id])
      return { rows, contacts, roles, scenes }
    },
  })
}

function accessLevel(b: Bundle, teamId: string) { return b.access.find((a) => a.team_id === teamId && a.section === 'cast_crew')?.level ?? 'none' }
export function canEditCrewFor(b: Bundle, teamId: string): boolean {
  if (isOwnerOrAdmin(b)) return true
  return b.myLinks.some((l) => l.team_id === teamId && (l.is_hod || l.can_edit) && accessLevel(b, teamId) === 'edit')
}
export const teamsICanEditCrew = (b: Bundle): Team[] => b.teams.filter((t) => canEditCrewFor(b, t.id))
/** Owner, admins and the people who edit Cast and crew may see phone and email. */
export function canSeeContacts(b: Bundle): boolean {
  return levelFor(b, 'cast_crew') === 'edit'
}

export const isFormer = (r: CrewRow) => r.from_account && !r.account_id && !r.name
export const displayName = (r: CrewRow) => (isFormer(r) ? 'Former member' : r.name || '')

/** The cast of a scene: characters (or names) of the cast people whose scenes include it, or who are in every scene. */
export function castNamesForScene(rows: CrewRow[], scenesOf: Map<string, string[]>, sceneId: string): string[] {
  return rows.filter((r) => r.kind === 'cast' && (r.all_scenes || (scenesOf.get(r.id) ?? []).includes(sceneId))).map((r) => r.character || r.name).filter(Boolean)
}

export const PEOPLE_BUCKET = 'people'
/** Signed links (valid an hour) for the people's pictures. */
export function usePeopleUrls(paths: string[]) {
  const key = [...paths].sort().join('|')
  return useQuery({
    queryKey: ['people-signed', key], enabled: paths.length > 0, staleTime: 45 * 60 * 1000,
    queryFn: async () => {
      const { data, error } = await supabase.storage.from(PEOPLE_BUCKET).createSignedUrls(paths, 3600)
      if (error) throw error
      return new Map(data.map((d) => [d.path ?? '', d.signedUrl ?? '']))
    },
  })
}
export async function uploadPersonPicture(pid: string, blob: Blob): Promise<string> {
  const path = `${pid}/${crypto.randomUUID()}.jpg`
  const { error } = await supabase.storage.from(PEOPLE_BUCKET).upload(path, blob, { contentType: 'image/jpeg', upsert: false })
  if (error) throw error
  return path
}
export async function removePersonPictures(paths: string[]) {
  if (paths.length) await supabase.storage.from(PEOPLE_BUCKET).remove(paths)
}
/** Delete every person picture of a project (used when the project is deleted). */
export async function removePeopleFolder(pid: string): Promise<void> {
  const { data } = await supabase.storage.from(PEOPLE_BUCKET).list(pid, { limit: 1000 })
  const names = (data ?? []).filter((x) => x.id).map((x) => `${pid}/${x.name}`)
  if (names.length) await supabase.storage.from(PEOPLE_BUCKET).remove(names)
}
