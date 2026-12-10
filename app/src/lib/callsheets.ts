import { useQuery } from '@tanstack/react-query'
import { supabase } from './supabase'
import { levelFor, type Bundle } from './project'
import { DEPARTMENT_ORDER } from './sections'
import type { CrewRow } from './castcrew'
import type { Scene } from './types'
import { headingParts, matchCast, type ShootDay } from './schedule'
import { googleMapsUrl, type Loc } from './locations'
import { timeText } from './shots'

export interface CallSheet { id: string; project_id: string; day_id: string; rev_no: number; published_at: string | null; published_by: string | null; created_at: string; locked: boolean; locked_at: string | null; locked_by: string | null }
/** Call and make-up time of one person on one shoot day, kept on the draft by person id. */
export type CallTimes = Record<string, { call?: string; makeup?: string }>
export interface SheetDraft { sheet_id: string; general_call: string; hospital: string; notes: string; shoot_start?: string; shoot_end?: string; not_called?: string[]; base_location_id?: string | null; call_times?: CallTimes; updated_at: string }
export interface SheetRevision { id: string; sheet_id: string; rev_no: number; snapshot: SheetSnapshot; note: string; published_by: string | null; published_at: string }

export interface SnapScene { id: string; number: string; heading: string; ie: string; tod: string; pages: string; partial?: string; cast: string[]; loc?: string }
/** One location of the day: the contact person, cost and permit details are never part of a call sheet. */
export interface SnapLocation {
  id: string; code: string; name: string; address: string; map_url: string; parking: string; access: string
  hospital: string; hospital_map_url: string; weather: string; scene_ids: string[]; base: boolean
}
export interface SnapCast { id: string; character: string; actor: string; call: string; makeup: string; look?: string }
export interface SnapPerson { id: string; name: string; role: string; call: string }
export interface SnapCrew { department: string; people: SnapPerson[] }
export interface SheetSnapshot {
  v: 1; project: string; schedule: string; day_no: number; day_count: number; date: string; location: string
  general_call: string; hospital: string; notes: string
  /** When shooting starts and ends that day (optional; older sheets have none). */
  shoot_start?: string; shoot_end?: string
  scenes: SnapScene[]; cast: SnapCast[]; crew: SnapCrew[]
  locations?: SnapLocation[]            // absent on sheets published before the Locations section existed
}

/** Edit access on Call sheets: the team's edit level plus HOD or an edit grant. Owner and admins always. */
export const canEditSheets = (b: Bundle) => levelFor(b, 'call_sheets') === 'edit'

export function useCallSheets(pid: string | undefined, editor: boolean) {
  return useQuery({
    queryKey: ['callsheets', pid, editor],
    enabled: Boolean(pid),
    refetchInterval: 20_000,
    queryFn: async () => {
      const [s, r, d] = await Promise.all([
        supabase.from('call_sheets').select('*').eq('project_id', pid!),
        supabase.from('call_sheet_revisions').select('*').eq('project_id', pid!).order('rev_no'),
        editor ? supabase.from('call_sheet_drafts').select('*').eq('project_id', pid!) : Promise.resolve({ data: [], error: null }),
      ])
      for (const x of [s, r, d]) if (x.error) throw x.error
      const revisions = new Map<string, SheetRevision[]>()
      for (const x of r.data as SheetRevision[]) revisions.set(x.sheet_id, [...(revisions.get(x.sheet_id) ?? []), x])
      return {
        sheets: new Map((s.data as CallSheet[]).map((x) => [x.day_id, x])),
        revisions,
        drafts: new Map(((d.data ?? []) as SheetDraft[]).map((x) => [x.sheet_id, x])),
      }
    },
  })
}

export interface SnapshotInput {
  project: string; schedule: string; days: ShootDay[]; day: ShootDay
  draft: Pick<SheetDraft, 'general_call' | 'hospital' | 'notes' | 'shoot_start' | 'shoot_end' | 'not_called'> & { call_times?: CallTimes }
  scenes: Scene[]                                   // the scenes of the day, in order
  sceneInfo: (s: Scene) => { pages: string; cast: string[] }
  partialOf?: (s: Scene) => string                   // for example "2 of 3 shots" when only some shots are on this day
  castRows: CrewRow[]; crewRows: CrewRow[]
  sceneLabel: (s: Scene) => string
  locations?: SnapLocation[]; locationOfScene?: Map<string, string>   // from buildLocations
  looksOf?: (personId: string, sceneIds: string[]) => string       // the Makeup and hair look names of an actor on this day, joined
}

/** Everything a call sheet shows, gathered from the shoot day, the breakdown and the cast and crew list. */
export function buildSnapshot(i: SnapshotInput): SheetSnapshot {
  const scenes: SnapScene[] = i.scenes.map((s) => {
    const hp = headingParts(s.heading); const info = i.sceneInfo(s)
    const loc = i.locationOfScene?.get(s.id)
    return { id: s.id, number: i.sceneLabel(s), heading: s.heading, ie: hp.ie, tod: hp.tod, pages: info.pages, partial: i.partialOf?.(s) ?? '', cast: info.cast, ...(loc ? { loc } : {}) }
  })
  const names: string[] = []
  for (const s of scenes) for (const n of s.cast) if (!names.some((x) => x.toLowerCase() === n.toLowerCase())) names.push(n)
  const cast: SnapCast[] = []
  const seen = new Set<string>()
  const dayScenes = i.scenes.map((s) => s.id)
  const look = (personId: string) => i.looksOf?.(personId, dayScenes) ?? ''
  for (const n of names) {
    const rows = matchCast(n, i.castRows)
    if (rows.length) for (const r of rows) { if (!seen.has(r.id)) { seen.add(r.id); cast.push({ id: r.id, character: r.character || r.role, actor: r.name, call: i.draft.call_times?.[r.id]?.call ?? '', makeup: i.draft.call_times?.[r.id]?.makeup ?? '', ...(look(r.id) ? { look: look(r.id) } : {}) }) } }
    else cast.push({ id: 'name:' + n.toLowerCase(), character: n, actor: '', call: '', makeup: '' })
  }
  const out = new Set(i.draft.not_called ?? [])
  const byDept = new Map<string, SnapPerson[]>()
  for (const r of i.crewRows) {
    if (r.kind !== 'crew' || (!r.name && !r.account_id) || out.has(r.id)) continue
    const dept = r.department || 'Crew'
    byDept.set(dept, [...(byDept.get(dept) ?? []), { id: r.id, name: r.name || 'Not named', role: r.role, call: i.draft.call_times?.[r.id]?.call ?? '' }])
  }
  const order = (d: string) => { const k = DEPARTMENT_ORDER.indexOf(d); return k < 0 ? 99 : k }
  const crew = [...byDept.entries()].sort((a, b) => order(a[0]) - order(b[0]) || a[0].localeCompare(b[0]))
    .map(([department, people]) => ({ department, people: people.sort((a, b) => a.role.localeCompare(b.role) || a.name.localeCompare(b.name)) }))
  const castShown = cast.filter((c) => !out.has(c.id))
  return {
    v: 1, project: i.project, schedule: i.schedule, day_no: i.days.findIndex((d) => d.id === i.day.id) + 1, day_count: i.days.length,
    date: i.day.day_date, location: i.day.location, general_call: i.draft.general_call, hospital: i.draft.hospital, notes: i.draft.notes, shoot_start: i.draft.shoot_start ?? '', shoot_end: i.draft.shoot_end ?? '', scenes, cast: castShown, crew,
    ...(i.locations?.length ? { locations: i.locations } : {}),
  }
}

export interface SheetDiff { changed: Set<string>; removed: { scenes: string[]; cast: string[]; crew: string[] } }
/** Only real times are kept, so an emptied field leaves no empty entry behind. */
export function cleanTimes(t: CallTimes): CallTimes {
  const out: CallTimes = {}
  for (const [id, v] of Object.entries(t)) {
    const e: { call?: string; makeup?: string } = {}
    if (v.call) e.call = v.call
    if (v.makeup) e.makeup = v.makeup
    if (e.call || e.makeup) out[id] = e
  }
  return out
}
export const NO_DIFF: SheetDiff = { changed: new Set(), removed: { scenes: [], cast: [], crew: [] } }

/** JSON with the keys in a fixed order. The database stores jsonb with its own key order, so plain JSON.stringify would call equal lines different. */
export function stable(x: unknown): string {
  if (Array.isArray(x)) return '[' + x.map(stable).join(',') + ']'
  if (x && typeof x === 'object') return '{' + Object.keys(x as object).sort().map((k) => JSON.stringify(k) + ':' + stable((x as Record<string, unknown>)[k])).join(',') + '}'
  return JSON.stringify(x) ?? 'null'
}

/** Which lines differ from the previous version. Keys: date, location, general_call, hospital, notes, shoot_start, shoot_end, scene:<id>, cast:<id>, crew:<id>. */
export function diffSnapshots(prev: SheetSnapshot | null | undefined, next: SheetSnapshot): SheetDiff {
  if (!prev) return NO_DIFF
  const changed = new Set<string>()
  for (const k of ['date', 'location', 'general_call', 'hospital', 'notes', 'shoot_start', 'shoot_end'] as const) if ((prev[k] ?? '') !== (next[k] ?? '')) changed.add(k)
  const sig = stable
  // a location block changed when anything but the weather changed (the forecast moves every day and is not marked)
  const noWeather = (l: SnapLocation) => ({ ...l, weather: '' })
  const pLocs = new Map((prev.locations ?? []).map((l) => [l.id, l]))
  for (const l of next.locations ?? []) { const p = pLocs.get(l.id); if (!p || sig(noWeather(p)) !== sig(noWeather(l))) changed.add('loc:' + l.id) }
  const pScenes = new Map(prev.scenes.map((s) => [s.id, s])), nScenes = new Map(next.scenes.map((s) => [s.id, s]))
  for (const s of next.scenes) { const p = pScenes.get(s.id); if (!p || sig(p) !== sig(s)) changed.add('scene:' + s.id) }
  const pCast = new Map(prev.cast.map((c) => [c.id, c])), nCast = new Map(next.cast.map((c) => [c.id, c]))
  for (const c of next.cast) { const p = pCast.get(c.id); if (!p || sig(p) !== sig(c)) changed.add('cast:' + c.id) }
  const pPeople = new Map(prev.crew.flatMap((d) => d.people.map((p) => [p.id, { ...p, department: d.department }] as const)))
  const nPeople = new Map(next.crew.flatMap((d) => d.people.map((p) => [p.id, { ...p, department: d.department }] as const)))
  for (const [id, p] of nPeople) { const o = pPeople.get(id); if (!o || sig(o) !== sig(p)) changed.add('crew:' + id) }
  return {
    changed,
    removed: {
      scenes: prev.scenes.filter((s) => !nScenes.has(s.id)).map((s) => `${s.number} ${s.heading}`),
      cast: prev.cast.filter((c) => !nCast.has(c.id)).map((c) => c.character),
      crew: [...pPeople.entries()].filter(([id]) => !nPeople.has(id)).map(([, p]) => p.name),
    },
  }
}
export const diffCount = (d: SheetDiff) => d.changed.size + d.removed.scenes.length + d.removed.cast.length + d.removed.crew.length

export interface LocationBlocksInput {
  locs: Loc[]                                   // every location of the project
  firstOf: Map<string, string>                   // scene id -> location id that is its first choice
  dayLocationId: string | null                   // the location chosen on the shoot day, if any
  weatherOf?: (l: Loc) => string
}
/**
 * The locations of one shoot day: every first-choice location of the day's scenes, plus the location chosen on the day.
 * Codes A, B, C follow the order, the day's own location (the unit base) first. A location with no pin or address still gets a block.
 */
export function buildLocations(scenes: Scene[], i: LocationBlocksInput): { locations: SnapLocation[]; locationOfScene: Map<string, string> } {
  const byId = new Map(i.locs.map((l) => [l.id, l]))
  const order: string[] = []
  const add = (id: string | null | undefined) => { if (id && byId.has(id) && !order.includes(id)) order.push(id) }
  add(i.dayLocationId)
  for (const s of scenes) add(i.firstOf.get(s.id))
  const codeOf = new Map(order.map((id, k) => [id, String.fromCharCode(65 + (k % 26))]))
  const locationOfScene = new Map<string, string>()
  for (const s of scenes) { const id = i.firstOf.get(s.id); const c = id ? codeOf.get(id) : undefined; if (c) locationOfScene.set(s.id, c) }
  const baseId = order[0]
  const locations: SnapLocation[] = order.map((id) => {
    const l = byId.get(id)!
    const q = l.lat != null && l.lng != null ? `${l.lat},${l.lng}` : [l.name, l.address].filter(Boolean).join(', ')
    return {
      id, code: codeOf.get(id)!, name: l.name, address: l.address, map_url: googleMapsUrl(q), parking: l.parking, access: l.access_restrictions,
      hospital: l.hospital, hospital_map_url: l.hospital.trim() ? googleMapsUrl(l.hospital.trim()) : '', weather: i.weatherOf?.(l) ?? '',
      scene_ids: scenes.filter((s) => i.firstOf.get(s.id) === id).map((s) => s.id), base: id === baseId,
    }
  })
  return { locations, locationOfScene }
}

export interface SendPreview { recipients: number; left_today: number }
export interface SendLogRow { batch: string; at: string; sender: string; people: number; sent: number; failed: number; waiting: number; unlocked: number }

export function useSendPreview(blockId: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: ['callsheet-preview', blockId], enabled: Boolean(blockId) && enabled,
    queryFn: async () => { const { data, error } = await supabase.rpc('call_sheet_send_preview', { sid: blockId }); if (error) throw error; return data as SendPreview },
  })
}
export function useSendLog(blockId: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: ['callsheet-sendlog', blockId], enabled: Boolean(blockId) && enabled, refetchInterval: 15_000,
    queryFn: async () => { const { data, error } = await supabase.rpc('call_sheet_send_log', { sid: blockId }); if (error) throw error; return (data ?? []) as SendLogRow[] },
  })
}

/** The Location line at the top of a call sheet: the text on the shoot day, else the day's places from its scenes (one name, or A Name, B Name). */
export function locationLine(s: Pick<SheetSnapshot, 'location' | 'locations'>): string {
  if (s.location?.trim()) return s.location.trim()
  const l = s.locations ?? []
  if (l.length === 1) return l[0].name
  return l.map((x) => `${x.code} ${x.name}`).join(', ')
}

/** The day's times must make sense (they are "HH:MM", so they compare as text): shooting cannot start before the general call, and cannot end before it starts. Empty times are not checked. */
export function checkDayTimes(x: { general_call: string; shoot_start: string; shoot_end: string }): { start?: string; end?: string } {
  const out: { start?: string; end?: string } = {}
  if (x.shoot_start && x.general_call && x.shoot_start < x.general_call) out.start = `Shooting cannot start before the general call (${x.general_call}).`
  if (x.shoot_end && x.shoot_start && x.shoot_end <= x.shoot_start) out.end = `Shooting must end after it starts (${x.shoot_start}).`
  else if (x.shoot_end && !x.shoot_start && x.general_call && x.shoot_end <= x.general_call) out.end = `Shooting must end after the general call (${x.general_call}).`
  return out
}

const clock = (x: string | undefined) => { const m = /^(\d{1,2}):(\d{2})$/.exec(x ?? ''); return m ? Number(m[1]) * 60 + Number(m[2]) : null }
/** Minutes between the shooting start and end, or null when either is not set or the end is not after the start. */
export function shootWindow(start: string | undefined, end: string | undefined): number | null {
  const a = clock(start), b = clock(end)
  return a == null || b == null || b <= a ? null : b - a
}
/** The sentence shown before locking when the day's shots need more time than the shooting time chosen. Empty when it fits or there is nothing to compare. */
export function timeWarning(needed: number, start: string | undefined, end: string | undefined): string {
  const have = shootWindow(start, end)
  if (!needed || have == null || needed <= have) return ''
  return `The shots of this day need ${timeText(needed)}, but the shooting time is ${timeText(have)} (${start} to ${end}). That is ${timeText(needed - have)} short.`
}
