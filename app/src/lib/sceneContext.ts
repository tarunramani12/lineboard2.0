import type { CrewRow } from './castcrew'
import type { Item } from './items'
import type { Loc, LocationsData } from './locations'
import type { Board, BoardImage } from './moodboard'
import type { Prop } from './props'
import type { BScene } from './breakdown'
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
}

export interface WhenInfo { block: Schedule; day: ShootDay; dayNo: number; dayCount: number }
export interface SceneContext {
  cast: CrewRow[]; crew: CrewRow[]
  locations: Loc[]
  props: Prop[]; gear: Item[]
  boards: { board: Board; images: BoardImage[] }[]
  when: WhenInfo | null
  breakdown: BScene | undefined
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
  const rows = (input.people?.rows ?? []).filter((r) => linked(r.all_scenes, input.people?.scenes.get(r.id), sceneId))
  const when = whenOfShot(input)

  const first = input.locations?.firstOf.get(sceneId)
  const locations = (input.locations?.locs ?? [])
    .filter((l) => linked(l.all_scenes, (input.locations?.scenes.get(l.id) ?? []).map((x) => x.scene_id), sceneId))
    .sort((a, b) => (a.id === first ? -1 : 0) - (b.id === first ? -1 : 0) || a.name.localeCompare(b.name))

  const props = (input.props?.props ?? []).filter((p) => linked(p.all_scenes, input.props?.links.get(p.id), sceneId))
  // gear belongs to a block: when the shot is scheduled, only that block's gear counts
  const gear = (input.gear?.items ?? []).filter((g) => linked(g.all_scenes, input.gear?.links.get(g.id), sceneId) && (!when || g.schedule_id === when.block.id))

  const boards = (input.boards?.boards ?? []).filter((b) => linked(b.all_scenes, input.boards?.links.get(b.id), sceneId))
    .map((board) => ({ board, images: input.boards?.images.get(board.id) ?? [] }))

  return {
    cast: rows.filter((r) => r.kind === 'cast'), crew: rows.filter((r) => r.kind === 'crew'),
    locations, props, gear, boards, when, breakdown: input.breakdown,
  }
}

/** The breakdown boxes the Needs tab shows (those with text), in the order of the sheet. */
export const NEEDS_BOXES = [
  { key: 'extras', label: 'Extras' }, { key: 'wardrobe', label: 'Wardrobe' }, { key: 'hair_makeup', label: 'Hair and make-up' },
  { key: 'sound', label: 'Sound' }, { key: 'special_effects', label: 'Special effects' }, { key: 'vfx', label: 'VFX' },
] as const
export const LOOK_BOXES = [{ key: 'synopsis', label: 'Synopsis' }, { key: 'camera', label: 'Camera' }, { key: 'notes', label: 'Notes' }] as const
export const filledBoxes = <K extends string>(b: BScene | undefined, list: readonly { key: K; label: string }[]) =>
  list.filter((x) => ((b as unknown as Record<string, string> | undefined)?.[x.key] ?? '').trim() !== '')
