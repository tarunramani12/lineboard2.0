import { describe, expect, it } from 'vitest'
import { filledBoxes, LOOK_BOXES, NEEDS_BOXES, sceneContext, whenOfShot, type SceneContextInput } from './sceneContext'

// small stand-ins: the function only reads ids, links, all_scenes and a few names
const as = <T,>(x: unknown) => x as T
const shot = { id: 'sh1', scene_id: 's3', position: 20 }
const person = (id: string, kind: 'cast' | 'crew', all = false) => as<SceneContextInput['people'] extends infer P ? (P extends { rows: (infer R)[] } ? R : never) : never>({ id, kind, all_scenes: all, name: id })

const base = (): SceneContextInput => ({
  sceneId: 's3', shot,
  people: {
    rows: [person('anna', 'cast'), person('marek', 'cast'), person('gaffer', 'crew'), person('driver', 'crew', true), person('other', 'cast')],
    scenes: new Map([['anna', ['s3']], ['marek', ['s3', 's4']], ['gaffer', ['s3']], ['other', ['s9']]]),
  },
  locations: as({
    locs: [{ id: 'bakery', name: 'Bakery', all_scenes: false }, { id: 'alley', name: 'Alley', all_scenes: false }, { id: 'sky', name: 'Sky', all_scenes: true }, { id: 'farm', name: 'Farm', all_scenes: false }],
    scenes: new Map([['bakery', [{ scene_id: 's3', rank: 'alternate' }]], ['alley', [{ scene_id: 's3', rank: 'first' }]], ['farm', [{ scene_id: 's9', rank: 'first' }]]]),
    firstOf: new Map([['s3', 'alley']]),
  }),
  props: as({ props: [{ id: 'tin', all_scenes: false }, { id: 'flour', all_scenes: true }, { id: 'gun', all_scenes: false }], links: new Map([['tin', ['s3']], ['gun', ['s5']]]) }),
  gear: as({ items: [{ id: 'lens', all_scenes: false, schedule_id: 'b1' }, { id: 'light', all_scenes: false, schedule_id: 'b2' }, { id: 'tripod', all_scenes: true, schedule_id: 'b1' }], links: new Map([['lens', ['s3']], ['light', ['s3']]]) }),
  boards: as({ boards: [{ id: 'look', all_scenes: false }, { id: 'all', all_scenes: true }, { id: 'no', all_scenes: false }], links: new Map([['look', ['s3']], ['no', ['s1']]]), images: new Map([['look', [{ id: 'i1' }]]]) }),
  schedule: as({
    schedules: [{ id: 'b1', name: 'Block 01' }, { id: 'b2', name: 'Block 02' }],
    days: [{ id: 'd1', schedule_id: 'b1', day_date: '2026-03-02' }, { id: 'd2', schedule_id: 'b1', day_date: '2026-03-03' }, { id: 'd3', schedule_id: 'b2', day_date: '2026-04-01' }],
    placements: [{ scene_id: 's3', day_id: 'd2', schedule_id: 'b1' }], shotPlacements: [],
  }),
})

describe('sceneContext', () => {
  it('picks the people linked to the scene and everyone marked All scenes, split into cast and crew', () => {
    const c = sceneContext(base())
    expect(c.cast.map((r) => r.id)).toEqual(['anna', 'marek'])
    expect(c.crew.map((r) => r.id)).toEqual(['gaffer', 'driver'])
  })
  it('lists the first-choice location first, then the others, All scenes included, other scenes left out', () => {
    expect(sceneContext(base()).locations.map((l) => l.id)).toEqual(['alley', 'bakery', 'sky'])
  })
  it('picks props linked to the scene or All scenes', () => {
    expect(sceneContext(base()).props.map((p) => p.id)).toEqual(['tin', 'flour'])
  })
  it('keeps only the gear of the shot\'s block when the shot is scheduled', () => {
    expect(sceneContext(base()).gear.map((g) => g.id)).toEqual(['lens', 'tripod'])
  })
  it('keeps the gear of every block when the shot is not scheduled', () => {
    const i = base(); i.schedule = as({ schedules: [], days: [], placements: [], shotPlacements: [] })
    expect(sceneContext(i).gear.map((g) => g.id)).toEqual(['lens', 'light', 'tripod'])
  })
  it('picks mood boards with their pictures', () => {
    const b = sceneContext(base()).boards
    expect(b.map((x) => x.board.id)).toEqual(['look', 'all'])
    expect(b[0].images).toHaveLength(1)
  })
  it('a thing linked to another scene does not appear', () => {
    const i = base(); i.sceneId = 's4'
    expect(sceneContext(i).cast.map((r) => r.id)).toEqual(['marek'])
    expect(sceneContext(i).props.map((p) => p.id)).toEqual(['flour'])
  })
  it('reads nothing from a part the viewer has no access to (not loaded)', () => {
    const i = base(); i.props = undefined; i.people = undefined
    const c = sceneContext(i)
    expect(c.props).toEqual([]); expect(c.cast).toEqual([])
  })
})

describe('whenOfShot', () => {
  it('follows the scene to its day, with the day number inside the block', () => {
    const w = whenOfShot(base())!
    expect(w.block.id).toBe('b1'); expect(w.day.id).toBe('d2'); expect(w.dayNo).toBe(2); expect(w.dayCount).toBe(2)
  })
  it('a shot with its own placement uses it, in another block', () => {
    const i = base(); i.schedule!.shotPlacements = as([{ shot_id: 'sh1', day_id: 'd3', schedule_id: 'b2' }])
    const w = whenOfShot(i)!
    expect(w.block.id).toBe('b2'); expect(w.dayNo).toBe(1); expect(w.dayCount).toBe(1)
  })
  it('is null when nothing schedules the shot', () => {
    const i = base(); i.schedule!.placements = []
    expect(whenOfShot(i)).toBeNull()
  })
})

describe('breakdown boxes', () => {
  it('shows only the boxes with text', () => {
    const b = as<never>({ extras: ' ', wardrobe: 'Apron', sound: '', vfx: 'Smoke', synopsis: 'Anna bakes', camera: '', notes: '' })
    expect(filledBoxes(b, NEEDS_BOXES).map((x) => x.key)).toEqual(['wardrobe', 'vfx'])
    expect(filledBoxes(b, LOOK_BOXES).map((x) => x.key)).toEqual(['synopsis'])
    expect(filledBoxes(undefined, NEEDS_BOXES)).toEqual([])
  })
})

describe('sceneContext with picks for one shot', () => {
  it('a kind with picks replaces the scene list; other kinds keep it', () => {
    const c = sceneContext({ ...base(), picks: { location: ['farm'], cast: ['other'], prop: ['gun'], mood: ['no'] } })
    expect(c.locations.map((l) => l.id)).toEqual(['farm'])
    expect(c.cast.map((r) => r.id)).toEqual(['other'])
    expect(c.crew.map((r) => r.id)).toEqual(['gaffer', 'driver'])
    expect(c.props.map((p) => p.id)).toEqual(['gun'])
    expect(c.boards.map((x) => x.board.id)).toEqual(['no'])
    expect(c.gear.map((g) => g.id)).toEqual(sceneContext(base()).gear.map((g) => g.id))
  })
  it('gear picked from another block still shows', () => {
    expect(sceneContext({ ...base(), picks: { gear: ['light'] } }).gear.map((g) => g.id)).toEqual(['light'])
  })
  it('an empty list of picks means the scene list', () => {
    expect(sceneContext({ ...base(), picks: { location: [] } }).locations.map((l) => l.id)).toEqual(['alley', 'bakery', 'sky'])
  })
})
