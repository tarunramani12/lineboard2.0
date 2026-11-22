import { describe, expect, it } from 'vitest'
import { canEditLooksFor, defaultLookTeam, looksForScene, looksOfPersonInScenes, minutesText, teamsIEditLooks, type Look, type LooksData } from './makeupHair'
import { looksForShot, sceneContext } from './sceneContext'
import { buildSnapshot, diffSnapshots } from './callsheets'
import { canDownload } from './downloads'
import { makeupHairReport } from './reports'
import type { CrewRow } from './castcrew'
import type { Bundle } from './project'
import type { Scene, Team } from './types'
import type { ShootDay } from './schedule'

const look = (id: string, name: string, over: Partial<Look> = {}): Look => ({
  id, project_id: 'p', team_id: 'mh', name, description: '', notes: '', minutes: null, all_scenes: false, created_at: '', updated_at: '', ...over,
})
const person = (id: string, name: string, over: Partial<CrewRow> = {}) => ({ id, name, kind: 'cast', character: '', role: '', department: 'Acting', all_scenes: false, account_id: null, ...over } as CrewRow)
const data = (looks: Look[], people: Record<string, string[]>, scenes: Record<string, string[]>): LooksData => ({
  looks, people: new Map(Object.entries(people)), scenes: new Map(Object.entries(scenes)), pictures: new Map(),
})

const maya = person('maya', 'Maya'), ravi = person('ravi', 'Ravi')
const natural = look('l1', 'Maya, day 1 natural', { minutes: 45 })
const bruised = look('l2', 'Ravi, bruised', { minutes: 90 })
const wet = look('l3', 'Wet hair', { all_scenes: true })          // no actor named, every scene
const lookData = data([natural, bruised, wet], { l1: ['maya'], l2: ['ravi', 'maya'] }, { l1: ['s1', 's2'], l2: ['s2'] })

describe('looks for a scene', () => {
  it('picks the looks ticked for the scene and every All scenes look', () => {
    expect(looksForScene(lookData, 's1').map((l) => l.id)).toEqual(['l1', 'l2', 'l3'].filter((id) => id !== 'l2'))
    expect(looksForScene(lookData, 's2').map((l) => l.id)).toEqual(['l1', 'l2', 'l3'])
    expect(looksForScene(lookData, 's9').map((l) => l.id)).toEqual(['l3'])
  })
  it('finds an actor\'s looks across the scenes of a shoot day, leaving out looks that name nobody', () => {
    expect(looksOfPersonInScenes(lookData, 'maya', ['s2']).map((l) => l.id)).toEqual(['l1', 'l2'])
    expect(looksOfPersonInScenes(lookData, 'ravi', ['s1'])).toEqual([])
    expect(looksOfPersonInScenes(lookData, 'ravi', ['s1', 's2']).map((l) => l.id)).toEqual(['l2'])
  })
})

describe('minutesText', () => {
  it('writes minutes and hours plainly, and nothing when no time is set', () => {
    expect(minutesText(null)).toBe('')
    expect(minutesText(45)).toBe('45 min')
    expect(minutesText(60)).toBe('1 h')
    expect(minutesText(75)).toBe('1 h 15 min')
  })
})

describe('looks in the shot context', () => {
  const input = { sceneId: 's2', people: { rows: [maya, ravi, person('lee', 'Lee')], scenes: new Map() }, looks: lookData }
  it('groups the looks by actor, then looks that name nobody', () => {
    const groups = looksForShot(input, [maya, ravi])
    expect(groups.map((g) => [g.person?.id ?? null, g.looks.map((l) => l.id)])).toEqual([['maya', ['l1', 'l2']], ['ravi', ['l2']], [null, ['l3']]])
  })
  it('shows an actor with an empty list when no look is chosen for them', () => {
    const groups = looksForShot(input, [person('lee', 'Lee')])
    expect(groups[0]).toMatchObject({ person: { id: 'lee' }, looks: [] })
  })
  it('shows an actor named on a look for the scene even when the scene\'s cast list lacks them', () => {
    const groups = looksForShot({ ...input, sceneId: 's1', looks: data([natural], { l1: ['maya'] }, { l1: ['s1'] }) }, [])
    expect(groups.map((g) => g.person?.id)).toEqual(['maya'])
  })
  it('is empty when the viewer cannot read Makeup and hair', () => {
    expect(looksForShot({ sceneId: 's2', people: input.people }, [maya])).toEqual([])
  })
  it('is part of sceneContext', () => {
    const c = sceneContext({ sceneId: 's2', shot: { id: 'sh', scene_id: 's2', position: 1 }, people: { rows: [maya, ravi], scenes: new Map([['maya', ['s2']], ['ravi', ['s2']]]) }, looks: lookData })
    expect(c.looks.map((g) => g.person?.id ?? null)).toEqual(['maya', 'ravi', null])
  })
})

describe('the call sheet line', () => {
  const day = (id: string, date: string): ShootDay => ({ id, project_id: 'p', schedule_id: 's', day_date: date, location: '', notes: '' })
  const scene = (id: string) => ({ id, display_number: id, heading: 'INT. ROOM - DAY' } as unknown as Scene)
  const snap = (looksOf?: (id: string, scenes: string[]) => string) => buildSnapshot({
    project: 'Film', schedule: 'Block 1', days: [day('d', '2026-03-02')], day: day('d', '2026-03-02'),
    draft: { general_call: '07:00', hospital: '', notes: '' }, scenes: [scene('s1'), scene('s2')],
    sceneInfo: () => ({ pages: '1', cast: ['Anna'] }), castRows: [person('maya', 'Maya', { character: 'Anna' })], crewRows: [], sceneLabel: (s) => s.display_number ?? '', looksOf,
  })
  const names = (id: string, scenes: string[]) => looksOfPersonInScenes(lookData, id, scenes).map((l) => l.name).join(', ')
  it('gives the actor the look names for the day, and nothing extra when there is none', () => {
    expect(snap(names).cast[0].look).toBe('Maya, day 1 natural, Ravi, bruised')
    expect('look' in snap().cast[0]).toBe(false)
  })
  it('marks the cast line changed when the look changes, and not when it stays', () => {
    const before = snap(names), after = snap(() => 'Maya, day 2 tired')
    expect(diffSnapshots(before, after).changed.has('cast:maya')).toBe(true)
    expect(diffSnapshots(before, snap(names)).changed.has('cast:maya')).toBe(false)
  })
  it('does not mark old revisions (without a look) when the person has no look', () => {
    expect(diffSnapshots(snap(), snap(() => '')).changed.has('cast:maya')).toBe(false)
  })
})

describe('who edits and downloads', () => {
  const teams = [{ id: 'mh', name: 'Makeup and hair' }, { id: 'dir', name: 'Direction' }] as Team[]
  const bundle = (role: string, links: { team_id: string; is_hod: boolean; can_edit: boolean }[], levels: Record<string, string>) =>
    ({ me: { role }, teams, access: Object.entries(levels).map(([team_id, level]) => ({ team_id, section: 'makeup_hair', level })), myLinks: links } as unknown as Bundle)
  const levels = { mh: 'edit', dir: 'view' }
  it('the head of Makeup and hair edits, a plain member and Direction do not', () => {
    expect(canEditLooksFor(bundle('member', [{ team_id: 'mh', is_hod: true, can_edit: false }], levels), 'mh')).toBe(true)
    expect(canEditLooksFor(bundle('member', [{ team_id: 'mh', is_hod: false, can_edit: true }], levels), 'mh')).toBe(true)
    expect(canEditLooksFor(bundle('member', [{ team_id: 'mh', is_hod: false, can_edit: false }], levels), 'mh')).toBe(false)
    expect(canEditLooksFor(bundle('member', [{ team_id: 'dir', is_hod: true, can_edit: false }], levels), 'mh')).toBe(false)
    expect(canEditLooksFor(bundle('admin', [], levels), 'mh')).toBe(true)
  })
  it('lists the teams a person edits for and picks Makeup and hair as the default', () => {
    const b = bundle('owner', [], levels)
    expect(teamsIEditLooks(b).map((t) => t.id)).toEqual(['mh', 'dir'])
    expect(defaultLookTeam(teams)).toBe('mh')
    expect(defaultLookTeam([teams[1]])).toBe('dir')
    expect(defaultLookTeam([])).toBe('')
  })
  it('the head downloads the PDF, Direction (read only) does not', () => {
    expect(canDownload(bundle('member', [{ team_id: 'mh', is_hod: true, can_edit: false }], levels), 'makeup')).toBe(true)
    expect(canDownload(bundle('member', [{ team_id: 'dir', is_hod: true, can_edit: false }], levels), 'makeup')).toBe(false)
  })
})

describe('makeupHairReport', () => {
  it('has one row per look with its cast, scenes and time', () => {
    const scenes = [{ id: 's1', display_number: '1' }, { id: 's2', display_number: '2' }] as unknown as Scene[]
    const r = makeupHairReport({ project: 'Film', size: 'a4', data: lookData, people: [maya, ravi], scenes })
    expect(r.title).toBe('Makeup and hair')
    expect(r.blocks[0].rows).toEqual([
      ['Maya, day 1 natural', 'Maya', '1, 2', '45 min', ''],
      ['Ravi, bruised', 'Maya, Ravi', '2', '1 h 30 min', ''],
      ['Wet hair', 'Any actor', 'All', '', ''],
    ])
  })
})
