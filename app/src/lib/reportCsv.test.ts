import { describe, expect, it } from 'vitest'
import { unzipSync, strFromU8 } from 'fflate'
import { csvCell, csvFromBlocks, csvText, zipBundle, type Report } from './reportPdf'
import { propsReport, shotsReport } from './reports'
import type { Scene, Team } from './types'
import type { Shot } from './shots'

describe('csv cells', () => {
  it('quotes commas, quotes and line breaks', () => {
    expect(csvCell('a,b')).toBe('"a,b"')
    expect(csvCell('say "hi"')).toBe('"say ""hi"""')
    expect(csvCell('two\nlines')).toBe('"two\nlines"')
    expect(csvCell('plain')).toBe('plain')
    expect(csvCell(null)).toBe('')
  })
  it('stops Excel reading text as a formula but leaves numbers and phone numbers alone', () => {
    expect(csvCell('=SUM(A1:A9)')).toBe("'=SUM(A1:A9)")
    expect(csvCell('@home')).toBe("'@home")
    expect(csvCell('-cmd')).toBe("'-cmd")
    expect(csvCell('+49 170 1234567')).toBe('+49 170 1234567')
    expect(csvCell('-12.5')).toBe('-12.5')
    expect(csvCell('3-1')).toBe('3-1')
  })
  it('starts with a byte-order mark and ends rows with CRLF', () => {
    const t = csvText({ head: ['A', 'B'], rows: [['1', 'é']] })
    expect(t.startsWith('﻿A,B\r\n')).toBe(true)
    expect(t.endsWith('1,é\r\n')).toBe(true)
  })
})

describe('csv from a report with no csv of its own', () => {
  const r: Report = { title: 'T', size: 'a4', footer: '', blocks: [
    { heading: 'Cast', cols: [{ label: 'Name', w: 1 }, { label: 'Role', w: 1 }], rows: [['Ana', 'Lead']] },
    { heading: 'Camera', cols: [{ label: 'Name', w: 1 }, { label: 'Role', w: 1 }], rows: [['Bo', 'DoP']] }] }
  it('puts the table heading in the first column', () => {
    expect(csvFromBlocks(r)).toEqual({ head: ['Section', 'Name', 'Role'], rows: [['Cast', 'Ana', 'Lead'], ['Camera', 'Bo', 'DoP']] })
  })
})

describe('the zip', () => {
  it('holds the PDF and the CSV under the same name', async () => {
    const zip = await zipBundle('film-shots', { pdf: new Blob(['%PDF-1.4 x']), csv: csvText({ head: ['A'], rows: [['1']] }) })
    const files = unzipSync(new Uint8Array(await zip.arrayBuffer()))
    expect(Object.keys(files).sort()).toEqual(['film-shots.csv', 'film-shots.pdf'])
    expect(strFromU8(files['film-shots.pdf'])).toBe('%PDF-1.4 x')
    expect(strFromU8(files['film-shots.csv'])).toContain('A\r\n1')
  })
})

describe('report CSVs have as many cells as headings', () => {
  const teams = [{ id: 't1', name: 'Camera' }] as unknown as Team[]
  const scenes = [{ id: 's1', heading: 'INT. KITCHEN - DAY', display_number: '1', status: 'active', sort_order: 1 }] as unknown as Scene[]
  const shots = [{ id: 'x1', scene_id: 's1', team_id: 't1', status: 'done', size: 'WS', shot_type: 'Static', lens: '35', movement: '', description: 'Wide, with a "kettle"', action: '', minutes: 20, ok_take: '3', silent: true, notes: '' }] as unknown as Shot[]
  it('shot list', () => {
    const r = shotsReport({ project: 'P', size: 'a4', scenes, shots, teams })
    expect(r.csv!.rows).toHaveLength(1)
    for (const row of r.csv!.rows) expect(row).toHaveLength(r.csv!.head.length)
    expect(r.csv!.rows[0][2]).toBe('1-1')
    expect(r.csv!.rows[0][8]).toBe('Wide, with a "kettle"')
  })
  it('props', () => {
    const r = propsReport({ project: 'P', size: 'a4', props: [{ id: 'p1', team_id: 't1', name: 'Kettle', description: '', quantity: 2, all_scenes: true }], links: new Map(), scenes, teams })
    expect(r.csv!.rows[0]).toHaveLength(r.csv!.head.length)
    expect(r.csv!.rows[0].slice(0, 2)).toEqual(['Kettle', '2'])
  })
})
