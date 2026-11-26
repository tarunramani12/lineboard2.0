import { describe, expect, it } from 'vitest'
import { progressPdf } from './progressReportPdf'
import { unzipSync, strFromU8 } from 'fflate'
import { dayTotals, progressCsv, progressZip, type ProgressInput, type ProgressReport, type ProgressShot } from './progress'

const rep = (id: string, date: string, extra: Partial<ProgressReport> = {}): ProgressReport => ({ id, project_id: 'p', schedule_id: 'b1', day_id: 'd' + id, report_date: date, general_call: '07:00', wrap_time: '18:10', notes: 'Good day', wrapped_at: '', wrapped_by: null, ...extra })
const take = (n: string, ok: boolean, ng: boolean) => ({ take: n, slate: '1', ok, ng, notes: '', roll: 'A001', camera: 'A', lens: '35mm', t_stop: 'T2.8', tc_in: '10:02:11', tc_out: '10:09:40', sound_roll: 'S01' })
const shot = (id: string, rid: string, label: string, outcome: ProgressShot['outcome'], extra: Partial<ProgressShot> = {}): ProgressShot => ({
  id, report_id: rid, shot_id: id, scene_id: 's1', position: 1, label, scene_label: '3', outcome, description: 'Wide of the kitchen', size: 'Wide shot', ok_take: '', comment: '', takes: [], ...extra })
const input = (): ProgressInput => ({
  project: 'The Kitchen Light', title: 'Block 01',
  reports: [rep('r1', '2026-03-02'), rep('r2', '2026-03-03', { wrap_time: '' })],
  shots: new Map([
    ['r1', [shot('a', 'r1', '3-1', 'done', { ok_take: '3', comment: 'Take 3 is the one, "good" performance; boom in take 1.', takes: [take('1', false, true), take('2', false, true), take('3', true, false)] }), shot('b', 'r1', '3-2', 'skipped', { position: 2 })]],
    ['r2', [shot('c', 'r2', '3-3', 'dropped', { description: 'Insert', position: 1 })]],
  ]),
  blockOf: () => 'Block 01', dayNoOf: (r) => (r.id === 'r1' ? 1 : 2),
  scenes: [{ id: 's1', sort_order: 10, heading: 'INT. KITCHEN - DAY', display_number: '3' }],
})

describe('progress report', () => {
  it('counts a day', () => {
    const t = dayTotals(input().shots.get('r1')!)
    expect(t).toMatchObject({ done: 1, skipped: 1, dropped: 0, total: 2, takes: 3, ok: 1, ng: 2, rolls: 'A001' })
  })
  it('writes one CSV row per shot with quotes escaped', () => {
    const csv = progressCsv(input()).trim().split('\n')
    expect(csv).toHaveLength(4)
    expect(csv[0]).toContain('OK take')
    expect(csv[1]).toContain('"Take 3 is the one, ""good"" performance; boom in take 1."')
    expect(csv[1]).toContain('1 NG; 2 NG; 3 OK')
    expect(csv[3]).toContain('Dropped')
  })
  it('makes a PDF and a zip with the PDF and the CSV', async () => {
    const blob = await progressPdf(input())
    expect(blob.size).toBeGreaterThan(2000)
    const zip = unzipSync(await progressZip(input()))
    const names = Object.keys(zip)
    expect(names.some((n) => n.endsWith('.pdf'))).toBe(true)
    expect(Array.from(zip[names.find((n) => n.endsWith('.csv'))!].slice(0, 3))).toEqual([0xef, 0xbb, 0xbf])   // a BOM so Excel reads the accents
    expect(strFromU8(zip[names.find((n) => n.endsWith('.pdf'))!]).startsWith('%PDF')).toBe(true)
  })
})
