import type { CrewRow } from './castcrew'
import type { Item } from './items'
import type { Loc, LocationsData } from './locations'
import type { Board, BoardImage } from './moodboard'
import type { Prop } from './props'
import type { BScene } from './breakdown'
import { entriesForScene, type ContEntry, type ContinuityData } from './continuity'
import { linkedTo, type Look, type LooksData } from './makeupHair'
import type { ShotPicks } from './shotPicks'
import { shotDayId, type Placement, type Schedule, type ShootDay, type ShotPlacement } from './schedule'

/**
 * What the crew needs for one shot, read from the tables the other pages own. Nothing here is stored: a shot looks up its scene and
 * picks every row that is linked to the scene or marked All scenes. Pure, so it can be tested without a screen.
 */
export interface SceneContextInput {
  sceneId: string
  shot: { id: string; scene_id: string; position: number }
  people?: { rows: CrewRow[]; scenes: Map<string, string[]> }
  locations?: LocationsData
  props?: { props: Prop[]; links: Map<string, string[]> }
  gear?: { items: Item[]; links: Map<string, string[]> }
  boards?: { boards: Board[]; links: Map<string, string[]>; images: Map<string, BoardImage[]> }
  schedule?: { schedules: Schedule[]; days: ShootDay[]; placements: Placement[]; shotPlacements: ShotPlacement[] }
  breakdown?: BScene
  looks?: LooksData
  continuity?: ContinuityData
  /** What this shot picked from the lists (per kind). A kind with picks replaces the scene's items; a kind without keeps them. */
  picks?: ShotPicks
}

/** The looks chosen for one actor in a scene. `person` is null for looks that name no actor (they apply to any actor in the scene). */
export interface LookGroup { person: CrewRow | null; looks: Look[] }

export interface WhenInfo { block: Schedule; day: ShootDay; dayNo: number; dayCount: number }
export interface SceneContext {
  cast: CrewRow[]; crew: CrewRow[]
  locations: Loc[]
  props: Prop[]; gear: Item[]
  boards: { board: Board; images: BoardImage[] }[]
  when: WhenInfo | null
  breakdown: BScene | undefined
  looks: LookGroup[]
  continuity: ContEntry[]
}

const linked = (allScenes: boolean | undefined, ids: string[] | undefined, sceneId: string) => Boolean(allScenes) || (ids ?? []).includes(sceneId)

export function whenOfShot(input: Pick<SceneContextInput, 'shot' | 'schedule'>): WhenInfo | null {
  const s = input.schedule
  if (!s) return null
  const dayId = shotDayId(input.shot, s.placements, s.shotPlacements)
  const day = dayId ? s.days.find((d) => d.id === dayId) : undefined
  const block = day ? s.schedules.find((b) => b.id === day.schedule_id) : undefined
  if (!day || !block) return null
  const inBlock = s.days.filter((d) => d.schedule_id === block.id).sort((a, z) => a.day_date.localeCompare(z.day_date))
  return { block, day, dayNo: inBlock.findIndex((d) => d.id === day.id) + 1, dayCount: inBlock.length }
}

export function sceneContext(input: SceneContextInput): SceneContext {
  const { sceneId } = input
  const pk = input.picks ?? {}
  const chosen = (kind: keyof ShotPicks, id: string) => (pk[kind] ?? []).includes(id)
  const rows = (input.people?.rows ?? []).filter((r) => (r.kind === 'cast' && pk.cast?.length) ? chosen('cast', r.id) : linked(r.all_scenes, input.people?.scenes.get(r.id), sceneId))
  const when = whenOfShot(input)

  const first = input.locations?.firstOf.get(sceneId)
  const locations = (input.locations?.locs ?? [])
    .filter((l) => pk.location?.length ? chosen('location', l.id) : linked(l.all_scenes, (input.locations?.scenes.get(l.id) ?? []).map((x) => x.scene_id), sceneId))
    .sort((a, b) => (a.id === first ? -1 : 0) - (b.id === first ? -1 : 0) || a.name.localeCompare(b.name))

  const props = (input.props?.props ?? []).filter((p) => pk.prop?.length ? chosen('prop', p.id) : linked(p.all_scenes, input.props?.links.get(p.id), sceneId))
  // gear belongs to a block: when the shot is scheduled, only that block's gear counts
  const gear = (input.gear?.items ?? []).filter((g) => pk.gear?.length ? chosen('gear', g.id) : linked(g.all_scenes, input.gear?.links.get(g.id), sceneId) && (!when || g.schedule_id === when.block.id))

  const boards = (input.boards?.boards ?? []).filter((b) => pk.mood?.length ? chosen('mood', b.id) : linked(b.all_scenes, input.boards?.links.get(b.id), sceneId))
    .map((board) => ({ board, images: input.boards?.images.get(board.id) ?? [] }))

  const cast = rows.filter((r) => r.kind === 'cast')
  return {
    cast, crew: rows.filter((r) => r.kind === 'crew'),
    locations, props, gear, boards, when, breakdown: input.breakdown,
    looks: looksForShot(input, cast),
    continuity: input.continuity ? entriesForScene(input.continuity, sceneId) : [],
  }
}

/** The looks of a scene by actor: every actor of the scene (with an empty list when none is chosen), then looks that name nobody. */
export function looksForShot(input: Pick<SceneContextInput, 'sceneId' | 'looks' | 'people' | 'picks'>, cast: CrewRow[]): LookGroup[] {
  const d = input.looks
  if (!d) return []
  const lp = input.picks?.look
  const here = d.looks.filter((l) => lp?.length ? lp.includes(l.id) : linkedTo(l, d.scenes.get(l.id), input.sceneId))
  const peopleOf = (l: Look) => d.people.get(l.id) ?? []
  const groups: LookGroup[] = cast.map((person) => ({ person, looks: here.filter((l) => peopleOf(l).includes(person.id)) }))
  // an actor named on a look for this scene who is not on the scene's cast list still shows
  const have = new Set(cast.map((r) => r.id))
  for (const l of here) for (const id of peopleOf(l)) {
    if (have.has(id)) continue
    const person = input.people?.rows.find((r) => r.id === id)
    if (!person) continue
    have.add(id)
    groups.push({ person, looks: here.filter((x) => peopleOf(x).includes(id)) })
  }
  const anyActor = here.filter((l) => peopleOf(l).length === 0)
  if (anyActor.length) groups.push({ person: null, looks: anyActor })
  return groups
}

/** The breakdown boxes the Needs tab shows (those with text), in the order of the sheet. */
export const NEEDS_BOXES = [
  { key: 'extras', label: 'Extras' }, { key: 'wardrobe', label: 'Wardrobe' }, { key: 'hair_makeup', label: 'Makeup and hair' },
  { key: 'sound', label: 'Sound' }, { key: 'special_effects', label: 'Special effects' }, { key: 'vfx', label: 'VFX' },
] as const
export const LOOK_BOXES = [{ key: 'synopsis', label: 'Synopsis' }, { key: 'camera', label: 'Camera' }, { key: 'notes', label: 'Notes' }] as const
export const filledBoxes = <K extends string>(b: BScene | undefined, list: readonly { key: K; label: string }[]) =>
  list.filter((x) => ((b as unknown as Record<string, string> | undefined)?.[x.key] ?? '').trim() !== '')
