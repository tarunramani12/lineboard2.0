import { useQuery } from '@tanstack/react-query'
import { supabase } from './supabase'
import { isOwnerOrAdmin, type Bundle } from './project'
import type { Stroke } from './storyboard'
import type { PicGroup, ReportPic } from './reportPdf'

export const LOC_BUCKET = 'locations'

export type PermitStatus = 'none' | 'to_apply' | 'applied' | 'approved'
export type LocStatus = 'idea' | 'shortlisted' | 'scouted' | 'locked' | 'rejected'
export interface LocLink { label: string; url: string }
export interface Loc {
  id: string; project_id: string; name: string; kind: string; int_ext: '' | 'INT' | 'EXT' | 'INT/EXT'; status: LocStatus
  address: string; lat: number | null; lng: number | null; parking: string; access_restrictions: string; hospital: string
  permit_required: boolean; permit_status: PermitStatus; permit_no: string
  notes: string; links: LocLink[]; locked_at: string | null; created_at: string; updated_at: string; all_scenes?: boolean
}
export interface LocContact { location_id: string; project_id: string; name: string; role: string; phone: string; email: string }
export type SceneRank = 'first' | 'alternate'
export interface LocScene { location_id: string; scene_id: string; rank: SceneRank }
export type AvailKind = 'available' | 'unavailable' | 'booked'
export interface LocAvail { id: string; location_id: string; start_date: string; end_date: string; kind: AvailKind; day_id: string | null; note: string }
export interface LocPhoto { id: string; location_id: string; path: string; bytes: number; caption: string; position: number; strokes: Stroke[]; created_at: string }

export const STATUSES: LocStatus[] = ['idea', 'shortlisted', 'scouted', 'locked', 'rejected']
export const STATUS_LABEL: Record<LocStatus, string> = { idea: 'Idea', shortlisted: 'Shortlisted', scouted: 'Scouted', locked: 'Locked', rejected: 'Rejected' }
/** The statuses a person can pick by hand. Locked is set by the Lock button. */
export const PERMIT_LABEL: Record<PermitStatus, string> = { none: 'Not started', to_apply: 'To apply', applied: 'Applied', approved: 'Approved' }
export const PICKABLE: LocStatus[] = ['idea', 'shortlisted', 'scouted', 'rejected']
export const AVAIL_LABEL: Record<AvailKind, string> = { available: 'Available', unavailable: 'Not available', booked: 'Booked' }

// Ready-made lists for the Choice dropdowns (values already used in the project are added by the dropdown).
export const KIND_DEFAULTS = ['House', 'Flat', 'Street', 'Shop', 'Office', 'Studio', 'Outdoors', 'Other']

export interface LocationsData {
  locs: Loc[]
  contacts: Map<string, LocContact>
  scenes: Map<string, LocScene[]>          // by location
  firstOf: Map<string, string>             // scene id -> location id that is its first choice
  avail: Map<string, LocAvail[]>
  photos: Map<string, LocPhoto[]>
}

const num = (v: unknown) => (v === null || v === undefined ? null : Number(v))

export function useLocations(pid: string | undefined) {
  return useQuery({
    queryKey: ['locations', pid],
    enabled: Boolean(pid),
    refetchInterval: 20_000,
    queryFn: async (): Promise<LocationsData> => {
      const [l, c, s, a, p] = await Promise.all([
        supabase.from('locations').select('*').eq('project_id', pid!),
        supabase.from('location_contacts').select('*').eq('project_id', pid!),
        supabase.from('location_scenes').select('*').eq('project_id', pid!),
        supabase.from('location_availability').select('*').eq('project_id', pid!),
        supabase.from('location_photos').select('*').eq('project_id', pid!),
      ])
      for (const r of [l, c, s, a, p]) if (r.error) throw r.error
      const locs = (l.data as Loc[]).map((x) => ({ ...x, lat: num(x.lat), lng: num(x.lng) })).sort((x, y) => x.name.localeCompare(y.name))
      const group = <T extends { location_id: string }>(rows: T[]) => { const m = new Map<string, T[]>(); for (const r of rows) m.set(r.location_id, [...(m.get(r.location_id) ?? []), r]); return m }
      const scenes = group(s.data as LocScene[])
      const firstOf = new Map<string, string>()
      for (const r of s.data as LocScene[]) if (r.rank === 'first') firstOf.set(r.scene_id, r.location_id)
      const photos = group((p.data as LocPhoto[]))
      for (const [id, list] of photos) photos.set(id, list.sort((x, y) => x.position - y.position || x.created_at.localeCompare(y.created_at)))
      return { locs, contacts: new Map((c.data as LocContact[]).map((x) => [x.location_id, x])), scenes, firstOf, avail: group(a.data as LocAvail[]), photos }
    },
  })
}

/** Anyone who may see contact people: owner, admins, Production and Direction (mirrors the database). */
export const canSeeLocationContacts = (b: Bundle) =>
  isOwnerOrAdmin(b) || b.myLinks.some((l) => { const t = b.teams.find((x) => x.id === l.team_id)?.role_tag; return t === 'production' || t === 'direction' })

/** Availability ranges that block a date (YYYY-MM-DD). */
export const blockedOn = (avail: LocAvail[], date: string) => avail.filter((a) => a.kind === 'unavailable' && a.start_date <= date && date <= a.end_date)

// ---- maps
const isApple = () => typeof navigator !== 'undefined' && /iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent) && 'ontouchend' in document
const enc = encodeURIComponent
/** A link that opens the place in the maps app: Apple Maps on Apple touch devices, Google Maps elsewhere. */
export function openInMapsUrl(l: { name?: string; address?: string; lat?: number | null; lng?: number | null }): string {
  const q = l.lat != null && l.lng != null ? `${l.lat},${l.lng}` : [l.name, l.address].filter(Boolean).join(', ')
  return isApple() ? `https://maps.apple.com/?q=${enc(q)}` : `https://www.google.com/maps/search/?api=1&query=${enc(q)}`
}
/** The same place as a Google Maps link that works in a PDF or an email. */
export const googleMapsUrl = (q: string) => `https://www.google.com/maps/search/?api=1&query=${enc(q)}`

/** Turn a stored Google Maps link into the right one for this device: Apple Maps on Apple touch devices. */
export function platformMapsUrl(googleUrl: string): string {
  if (!googleUrl || !isApple()) return googleUrl
  try { const q = new URL(googleUrl).searchParams.get('query'); return q ? `https://maps.apple.com/?q=${enc(q)}` : googleUrl } catch { return googleUrl }
}

export interface Found { label: string; lat: number; lng: number }
/** Look an address up in OpenStreetMap's search. Called only when a person presses Find, one request each time. */
export async function searchAddress(q: string): Promise<Found[]> {
  const r = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&q=${enc(q)}`, { headers: { Accept: 'application/json' } })
  if (!r.ok) throw new Error('The address search is not available right now. Try again in a moment, or click the map to place the pin.')
  const rows = (await r.json()) as { display_name: string; lat: string; lon: string }[]
  return rows.map((x) => ({ label: x.display_name, lat: Math.round(Number(x.lat) * 1e6) / 1e6, lng: Math.round(Number(x.lon) * 1e6) / 1e6 }))
}

// ---- photos
export function useLocationUrls(paths: string[]) {
  const key = [...paths].sort().join('|')
  return useQuery({
    queryKey: ['loc-signed', key],
    enabled: paths.length > 0,
    staleTime: 45 * 60 * 1000,
    queryFn: async () => {
      const { data, error } = await supabase.storage.from(LOC_BUCKET).createSignedUrls(paths, 3600)
      if (error) throw error
      return new Map(data.map((d) => [d.path ?? '', d.signedUrl ?? '']))
    },
  })
}
export async function uploadLocationPhoto(pid: string, lid: string, blob: Blob): Promise<string> {
  const path = `${pid}/${lid}/${crypto.randomUUID()}.jpg`
  const { error } = await supabase.storage.from(LOC_BUCKET).upload(path, blob, { contentType: 'image/jpeg', upsert: false })
  if (error) throw error
  return path
}
export async function removeLocationFiles(paths: string[]) {
  if (paths.length) await supabase.storage.from(LOC_BUCKET).remove(paths)
}
/** Delete every file under a folder of the bucket (a project, or one location). */
export async function removeLocationFolder(prefix: string): Promise<void> {
  const { data } = await supabase.storage.from(LOC_BUCKET).list(prefix, { limit: 1000 })
  const files = (data ?? []).filter((x) => x.id).map((x) => `${prefix}/${x.name}`)
  const dirs = (data ?? []).filter((x) => !x.id).map((x) => `${prefix}/${x.name}`)
  if (files.length) await supabase.storage.from(LOC_BUCKET).remove(files)
  for (const d of dirs) await removeLocationFolder(d)
}

/** The location names of a scene, first choice first: every location linked to the scene, plus any location that is in all scenes. */
export function locationNamesForScene(data: LocationsData | undefined, sceneId: string): string[] {
  if (!data) return []
  const first = data.firstOf.get(sceneId)
  const names = data.locs.filter((l) => l.all_scenes || (data.scenes.get(l.id) ?? []).some((x) => x.scene_id === sceneId))
    .sort((a, b) => (a.id === first ? -1 : 0) - (b.id === first ? -1 : 0) || a.name.localeCompare(b.name))
  return names.map((l) => l.name)
}


/** The location photos for the PDF, one group per location (in the report's order): each photo is fetched, shrunk to about 900 px, and
 *  drawn together with any pen marks, so the PDF shows what the screen shows. A photo that cannot be loaded is left out. */
export async function locationPicGroups(data: LocationsData, order: Loc[]): Promise<PicGroup[]> {
  const withPhotos = order.filter((l) => (data.photos.get(l.id) ?? []).length > 0)
  const paths = withPhotos.flatMap((l) => (data.photos.get(l.id) ?? []).map((p) => p.path))
  if (!paths.length) return []
  const { data: signed, error } = await supabase.storage.from(LOC_BUCKET).createSignedUrls(paths, 600)
  if (error) throw error
  const url = new Map((signed ?? []).map((d) => [d.path ?? '', d.signedUrl ?? '']))
  const { loadImage, paintFrame } = await import('./storyboard')
  const one = async (p: LocPhoto): Promise<ReportPic | null> => {
    try {
      const im = await loadImage(url.get(p.path) ?? '')
      const k = Math.min(1, 900 / Math.max(im.naturalWidth, im.naturalHeight))
      const w = Math.max(1, Math.round(im.naturalWidth * k)), h = Math.max(1, Math.round(im.naturalHeight * k))
      const c = document.createElement('canvas'); c.width = w; c.height = h
      paintFrame(c.getContext('2d')!, w, h, [{ img: im, w, h, opacity: 1, visible: true }], p.strokes ?? [])
      return { dataUrl: c.toDataURL('image/jpeg', 0.78), w, h, caption: p.caption }
    } catch { return null }
  }
  const out: PicGroup[] = []
  for (const l of withPhotos) {
    const photos = [...(data.photos.get(l.id) ?? [])].sort((a, b) => a.position - b.position)
    const pics: ReportPic[] = []
    for (let i = 0; i < photos.length; i += 4) pics.push(...(await Promise.all(photos.slice(i, i + 4).map(one))).filter((x): x is ReportPic => x !== null))
    if (pics.length) out.push({ heading: `Photos: ${l.name}`, pics })
  }
  return out
}
