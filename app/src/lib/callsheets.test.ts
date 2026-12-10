import { describe, expect, it } from 'vitest'
import { buildSnapshot, checkDayTimes, shootWindow, timeWarning, diffCount, diffSnapshots, type SheetSnapshot } from './callsheets'
import type { CrewRow } from './castcrew'
import type { Scene } from './types'
import type { ShootDay } from './schedule'

const day = (id: string, date: string, location = ''): ShootDay => ({ id, project_id: 'p', schedule_id: 's', day_date: date, location, notes: '' })
const scene = (id: string, n: string, heading: string) => ({ id, display_number: n, heading } as unknown as Scene)
const row = (over: Partial<CrewRow>) => ({ id: Math.random().toString(), kind: 'crew', name: '', role: '', character: '', department: '', account_id: null, ...over } as CrewRow)

const base = () => buildSnapshot({
  project: 'Film', schedule: 'Block 1', days: [day('d1', '2026-03-02'), day('d2', '2026-03-03')], day: day('d2', '2026-03-03', 'Harbour'),
  draft: { general_call: '07:00', hospital: 'City', notes: '', call_times: { c1: { call: '08:00', makeup: '07:15' } } },
  scenes: [scene('a', '1', 'INT. KITCHEN - DAY'), scene('b', '2', 'EXT. HARBOUR - NIGHT')],
  sceneInfo: (s) => ({ pages: '1', cast: s.id === 'a' ? ['Anna', 'Bob'] : ['Anna'] }),
  castRows: [row({ id: 'c1', kind: 'cast', name: 'Maya', role: 'Actor', character: 'Anna' })],
  crewRows: [row({ id: 'k1', name: 'Sam', role: 'Gaffer', department: 'Lighting and grip' }), row({ id: 'k2', name: 'Lee', role: 'Director', department: 'Direction' }), row({ id: 'k3', kind: 'cast', name: 'Maya' })],
  sceneLabel: (s) => s.display_number ?? '',
})

describe('buildSnapshot', () => {
  it('gathers the day, scenes, cast and crew by team', () => {
    const s = base()
    expect(s).toMatchObject({ day_no: 2, day_count: 2, date: '2026-03-03', location: 'Harbour', general_call: '07:00' })
    expect(s.scenes.map((x) => [x.number, x.ie, x.tod])).toEqual([['1', 'INT', 'DAY'], ['2', 'EXT', 'NIGHT']])
    expect(s.cast).toEqual([
      { id: 'c1', character: 'Anna', actor: 'Maya', call: '08:00', makeup: '07:15' },
      { id: 'name:bob', character: 'Bob', actor: '', call: '', makeup: '' },
    ])
    expect(s.crew.map((d) => d.department)).toEqual(['Direction', 'Lighting and grip'])
  })
})

describe('diffSnapshots', () => {
  it('marks nothing for a first issue or an identical sheet', () => {
    expect(diffCount(diffSnapshots(null, base()))).toBe(0)
    expect(diffCount(diffSnapshots(base(), base()))).toBe(0)
  })
  it('marks a changed shooting start or end, but not an older sheet that has neither', () => {
    const old = { ...base() } as SheetSnapshot; delete old.shoot_start; delete old.shoot_end
    expect(diffCount(diffSnapshots(old, base()))).toBe(0)
    const d = diffSnapshots(base(), { ...base(), shoot_start: '08:30', shoot_end: '18:00' })
    expect([...d.changed].sort()).toEqual(['shoot_end', 'shoot_start'])
  })
  it('ignores the key order the database gives back', () => {
    const prev = base()
    const reordered = JSON.parse(JSON.stringify(prev, (_k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).reverse()) : v)))
    expect(diffCount(diffSnapshots(reordered, prev))).toBe(0)
  })
  it('marks changed details, scenes, cast and crew, and lists what was removed', () => {
    const prev = base(); const next: SheetSnapshot = JSON.parse(JSON.stringify(prev))
    next.general_call = '06:30'; next.location = 'Studio'
    next.scenes[1].heading = 'EXT. HARBOUR - DAWN'; next.scenes.shift()
    next.cast[0].call = '07:30'; next.crew[1].people[0].call = '06:00'; next.crew.shift()
    const d = diffSnapshots(prev, next)
    expect([...d.changed].sort()).toEqual(['cast:c1', 'crew:k1', 'general_call', 'location', 'scene:b'])
    expect(d.removed.scenes).toEqual(['1 INT. KITCHEN - DAY'])
    expect(d.removed.crew).toEqual(['Lee'])
  })
})

describe('checkDayTimes', () => {
  it('accepts sensible times and empty ones', () => {
    expect(checkDayTimes({ general_call: '07:00', shoot_start: '08:00', shoot_end: '18:00' })).toEqual({})
    expect(checkDayTimes({ general_call: '', shoot_start: '', shoot_end: '' })).toEqual({})
    expect(checkDayTimes({ general_call: '07:00', shoot_start: '07:00', shoot_end: '' })).toEqual({})
  })
  it('refuses a start before the general call', () => {
    expect(checkDayTimes({ general_call: '07:00', shoot_start: '06:30', shoot_end: '' }).start).toContain('07:00')
  })
  it('refuses an end before or at the start, or before the call when there is no start', () => {
    expect(checkDayTimes({ general_call: '07:00', shoot_start: '08:00', shoot_end: '07:59' }).end).toContain('08:00')
    expect(checkDayTimes({ general_call: '07:00', shoot_start: '08:00', shoot_end: '08:00' }).end).toBeTruthy()
    expect(checkDayTimes({ general_call: '07:00', shoot_start: '', shoot_end: '06:00' }).end).toContain('07:00')
  })
})

describe('time needed against time chosen', () => {
  it('measures the shooting window', () => {
    expect(shootWindow('08:00', '18:00')).toBe(600)
    expect(shootWindow('08:00', '')).toBeNull()
    expect(shootWindow('18:00', '08:00')).toBeNull()
  })
  it('warns only when the shots need more than the window', () => {
    expect(timeWarning(600, '08:00', '18:00')).toBe('')
    expect(timeWarning(0, '08:00', '09:00')).toBe('')
    expect(timeWarning(600, '', '')).toBe('')
    expect(timeWarning(600, '08:00', '16:00')).toContain('2 h short')
    expect(timeWarning(600, '08:00', '16:00')).toContain('10 h')
  })
})

describe('people not called on a day', () => {
  const build = (out: string[]) => buildSnapshot({
    project: 'Film', schedule: 'Block 1', days: [day('d1', '2026-03-02')], day: day('d1', '2026-03-02'),
    draft: { general_call: '', hospital: '', notes: '', not_called: out },
    scenes: [scene('a', '1', 'INT. KITCHEN - DAY')], sceneInfo: () => ({ pages: '1', cast: ['Anna', 'Bob'] }),
    castRows: [row({ id: 'c1', kind: 'cast', name: 'Maya', character: 'Anna' })],
    crewRows: [row({ id: 'k1', name: 'Sam', role: 'Gaffer', department: 'Lighting and grip' }), row({ id: 'k2', name: 'Lee', role: 'Director', department: 'Direction' })],
    sceneLabel: (s) => s.display_number ?? '',
  })
  it('keeps everyone when nobody is listed', () => {
    expect(build([]).cast.map((c) => c.id)).toEqual(['c1', 'name:bob'])
  })
  it('leaves out an actor, a character with no actor yet, and a crew member, and drops an empty team', () => {
    const s = build(['c1', 'name:bob', 'k2'])
    expect(s.cast).toEqual([])
    expect(s.crew.map((d) => d.department)).toEqual(['Lighting and grip'])
  })
})
