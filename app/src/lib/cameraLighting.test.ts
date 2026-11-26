import { describe, expect, it } from 'vitest'
import { takeCount, takesForScene, type CameraData, type CameraReport, type Take } from './camera'
import { nextNumber } from '../pages/Camera'
import { nextTakeFor, takeShotKey } from './camera'
import { diagramsForScene, nextFixtureNo, shapeInfo, type Diagram, type LightingData, type Shape } from './lighting'

const report = (id: string, date: string | null, roll: string): CameraReport => ({ id, project_id: 'p', sheet_no: '', report_date: date, dop: '', camera: 'A', roll, body: '', codec: '', frame_rate: '', shutter: '', iso: '', white_balance: '', ac1: '', ac2: '', look_lut: '', notes: '', created_at: '2026-01-01', updated_at: '2026-01-01' })
const take = (id: string, reportId: string, sceneId: string | null, position = 0): Take => ({ id, report_id: reportId, project_id: 'p', scene_id: sceneId, shot_id: null, day_shot_id: null, shot_label: '', slate: '', take: '', lens: '', t_stop: '', filter: '', nd: '', iso: '', shutter: '', white_balance: '', tc_in: '', tc_out: '', focus_distance: '', sound_roll: '', circled: false, no_good: false, notes: '', position })

describe('takesForScene', () => {
  // newest roll first in the data, as the page sorts it
  const data: CameraData = {
    reports: [report('r2', '2026-02-02', 'A002'), report('r1', '2026-02-01', 'A001')],
    takes: new Map([['r1', [take('t1', 'r1', 's1'), take('t2', 'r1', 's2')]], ['r2', [take('t3', 'r2', 's1'), take('t4', 'r2', null)]]]),
  }
  it('lists a scene\'s takes grouped by roll, oldest roll first', () => {
    const g = takesForScene(data, 's1')
    expect(g.map((x) => x.report.roll)).toEqual(['A001', 'A002'])
    expect(g.map((x) => x.takes.map((t) => t.id))).toEqual([['t1'], ['t3']])
  })
  it('skips rolls with no take in the scene and takes without a scene', () => {
    expect(takesForScene(data, 's2').map((x) => x.report.roll)).toEqual(['A001'])
    expect(takesForScene(data, 'nope')).toEqual([])
  })
  it('counts the takes and copes with no data', () => {
    expect(takeCount(takesForScene(data, 's1'))).toBe(2)
    expect(takesForScene(undefined, 's1')).toEqual([])
  })
})

describe('nextNumber (the next take and the next roll)', () => {
  it('adds one to a plain take number', () => { expect(nextNumber('1')).toBe('2'); expect(nextNumber('9')).toBe('10'); expect(nextNumber('12')).toBe('13') })
  it('keeps the letters and the width of a roll number', () => { expect(nextNumber('A001')).toBe('A002'); expect(nextNumber('A009')).toBe('A010'); expect(nextNumber('A999')).toBe('A1000') })
  it('adds one to the number at the end only', () => { expect(nextNumber('2B3')).toBe('2B4') })
  it('starts at 1 for nothing and gives text without a number a 2', () => { expect(nextNumber('')).toBe('1'); expect(nextNumber('  ')).toBe('1'); expect(nextNumber('pickup')).toBe('pickup 2') })
})

describe('lighting diagrams', () => {
  const d = (id: string, scene: string): Diagram => ({ id, project_id: 'p', scene_id: scene, title: '', set_room: '', slate: '', int_ext: '', day_night: '', story_time: '', colour_temp: '', key_stop: '', contrast_ratio: '', iso: '', scale: '', north_deg: 0, status: 'draft', shapes: [], notes: '', created_at: id, updated_at: id })
  const data: LightingData = { diagrams: [d('a', 's1'), d('b', 's1'), d('c', 's2')], fixtures: new Map(), practicals: new Map() }
  it('finds every diagram of a scene (one or more)', () => {
    expect(diagramsForScene(data, 's1').map((x) => x.id)).toEqual(['a', 'b'])
    expect(diagramsForScene(data, 's3')).toEqual([])
    expect(diagramsForScene(undefined, 's1')).toEqual([])
  })
  it('numbers the next light one higher than the highest', () => {
    const shapes: Shape[] = [{ id: '1', t: 'fresnel', x: 0, y: 0, n: 1 }, { id: '2', t: 'led', x: 0, y: 0, n: 4 }, { id: '3', t: 'camera', x: 0, y: 0 }]
    expect(nextFixtureNo(shapes)).toBe(5)
    expect(nextFixtureNo([])).toBe(1)
  })
  it('knows how each shape is drawn', () => {
    expect(shapeInfo('wall').kind).toBe('line')
    expect(shapeInfo('furniture').kind).toBe('box')
    expect(shapeInfo('text').kind).toBe('text')
    expect(shapeInfo('fresnel').kind).toBe('symbol')
  })
})

describe('the take number after picking a shot', () => {
  it('is 1 for a shot with no takes', () => { expect(nextTakeFor([])).toBe('1'); expect(nextTakeFor(['', ' '])).toBe('1') })
  it('is one more than the highest take of that shot', () => { expect(nextTakeFor(['1', '2', '3'])).toBe('4'); expect(nextTakeFor(['3', '1'])).toBe('4'); expect(nextTakeFor(['9'])).toBe('10') })
  it('reads the number in a take such as 2A', () => { expect(nextTakeFor(['2A'])).toBe('3') })
  it('names the shot of a take by a normal shot or by a pickup', () => {
    expect(takeShotKey({ shot_id: 's1', day_shot_id: null })).toBe('s1')
    expect(takeShotKey({ shot_id: null, day_shot_id: 'p1' })).toBe('d:p1')
    expect(takeShotKey({ shot_id: null, day_shot_id: null })).toBe('')
  })
})
