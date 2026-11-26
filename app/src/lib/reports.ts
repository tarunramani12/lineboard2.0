import { TEXT_COLUMNS, type BScene } from './breakdown'
import type { CrewContact, CrewRow } from './castcrew'
import { STATUS_LABEL, formatMoney, type Item, type ItemCost, type ItemKind } from './items'
import { dayEntries, formatDate, formatRange, headingParts, scenesOnAnyDay, type Placement, type Schedule, type ShootDay, type ShotPlacement } from './schedule'
import { STATUS_TEXT, shotLabel, sizeName, timeText, type Shot } from './shots'
import { stamp, type Block, type Report, type Paper, type PicGroup } from './reportPdf'
import { AVAIL_LABEL, PERMIT_LABEL, STATUSES, STATUS_LABEL as LOC_STATUS, type LocationsData } from './locations'
import type { Scene, Team } from './types'
import { minutesText, type Look, type LooksData } from './makeupHair'

const num = (s: Scene, all: Scene[]) => s.display_number ?? String(all.indexOf(s) + 1)
const meta = (project: string) => `${project}  ·  ${stamp()}`

export function breakdownReport(a: { project: string; size: Paper; scenes: Scene[]; forms: Map<string, BScene>; locationOf: (sceneId: string) => string[]; castOf: (sceneId: string) => string[] }): Report {
  const rows = a.scenes.filter((s) => s.status === 'active').map((s) => {
    const f = a.forms.get(s.id)
    return [num(s, a.scenes), (s.heading || 'No heading'), a.locationOf(s.id).join(', '), a.castOf(s.id).join(', ')].concat(TEXT_COLUMNS.map((c) => f?.[c.key] ?? ''))
  })
  const cols = [{ label: 'Sc', w: 5 }, { label: 'Heading', w: 18 }, { label: 'Location', w: 14 }, { label: 'Cast', w: 14 }, ...TEXT_COLUMNS.map((c) => ({ label: c.label, w: c.wide ? 22 : 11 }))]
  return { title: 'Breakdown', subtitle: 'One row per scene. Location and cast come from the Locations and Cast and crew lists; the other columns are written by Direction.', meta: meta(a.project), size: a.size, landscape: true,
    blocks: [{ cols, rows, empty: 'No scenes yet.' }], footer: `${a.project}, breakdown`,
    csv: { head: ['Scene', 'Heading', 'Location', 'Cast', ...TEXT_COLUMNS.map((c) => c.label)], rows } }
}

export function castCrewReport(a: { project: string; size: Paper; rows: CrewRow[]; contacts: Map<string, CrewContact>; withContacts: boolean; teams: Team[]; scenes?: Map<string, string[]> }): Report {
  const name = (r: CrewRow) => (r.from_account && !r.account_id && !r.name ? 'Former member' : r.name || (r.kind === 'cast' ? 'Not cast yet' : 'No name'))
  const contact = (r: CrewRow) => { const c = a.contacts.get(r.id); return c ? [c.phone, c.email].filter(Boolean).join('  ') : '' }
  const team = (id: string) => a.teams.find((t) => t.id === id)?.name ?? ''
  const cols = (first: string) => [{ label: first, w: 22 }, { label: 'Role', w: 24 }, { label: 'Scenes', w: 18 }, ...(a.withContacts ? [{ label: 'Contact', w: 26 }] : [{ label: 'Managed by', w: 14 }])]
  const line = (r: CrewRow) => [name(r), r.kind === 'cast' ? `as ${r.character || r.role}` : r.role, (a.scenes?.get(r.id) ?? []).join(', '), a.withContacts ? contact(r) : team(r.team_id)]
  const cast = a.rows.filter((r) => r.kind === 'cast'), crew = a.rows.filter((r) => r.kind === 'crew')
  const depts = [...new Set(crew.map((r) => r.department || 'Crew'))].sort((x, y) => x.localeCompare(y))
  const blocks: Block[] = [{ heading: 'Cast', cols: cols('Actor'), rows: cast.map(line), empty: 'No cast yet.' },
    ...depts.map((d) => ({ heading: d, cols: cols('Name'), rows: crew.filter((r) => (r.department || 'Crew') === d).map(line) }))]
  const csvRows = [...cast, ...crew].map((r) => { const c = a.contacts.get(r.id); return [name(r), r.kind === 'cast' ? 'Cast' : 'Crew', r.kind === 'cast' ? (r.character || r.role) : r.role, r.kind === 'cast' ? '' : (r.department || 'Crew'), team(r.team_id), (a.scenes?.get(r.id) ?? []).join(', '), ...(a.withContacts ? [c?.phone ?? '', c?.email ?? ''] : [])] })
  const csv = { head: ['Name', 'Cast or crew', 'Role or character', 'Department', 'Managed by', 'Scenes', ...(a.withContacts ? ['Phone', 'Email'] : [])], rows: csvRows }
  return { title: 'Cast and crew', subtitle: a.withContacts ? undefined : 'Phone and email are not included.', meta: meta(a.project), size: a.size, blocks, footer: `${a.project}, cast and crew`, csv }
}

export function itemsReport(a: { project: string; size: Paper; kind: ItemKind; schedule: Schedule; items: Item[]; costs: Map<string, ItemCost> | null; teams: Team[]; links: Map<string, string[]>; scenes: Scene[] }): Report {
  const team = (id: string) => a.teams.find((t) => t.id === id)?.name ?? ''
  const title = a.kind === 'prop' ? 'Props' : 'Gear'
  const showCost = a.costs !== null
  const sceneNums = (id: string) => (a.links.get(id) ?? []).map((sid) => { const s = a.scenes.find((x) => x.id === sid); return s ? num(s, a.scenes) : '' }).filter(Boolean).join(', ')
  const cols = [{ label: 'Item', w: 22 }, { label: 'Qty', w: 6, align: 'right' as const }, { label: 'Category', w: 14 }, { label: 'Status', w: 11 }, { label: 'Supplier', w: 14 }, { label: 'Scenes', w: 10 }, ...(showCost ? [{ label: 'Cost', w: 11, align: 'right' as const }] : [])]
  const depts = [...new Set(a.items.map((i) => team(i.team_id)))].sort()
  const blocks: Block[] = depts.map((d) => ({
    heading: d, cols,
    rows: a.items.filter((i) => team(i.team_id) === d).sort((x, y) => x.name.localeCompare(y.name)).map((i) => [i.name, String(i.quantity), i.category, STATUS_LABEL[i.status], i.supplier, sceneNums(i.id), ...(showCost ? [a.costs!.get(i.id) ? formatMoney(a.costs!.get(i.id)!.amount, a.costs!.get(i.id)!.currency) : ''] : [])]),
  }))
  if (!blocks.length) blocks.push({ cols, rows: [], empty: `No ${title.toLowerCase()} on this list yet.` })
  const csv = {
    head: ['Team', 'Item', 'Quantity', 'Category', 'Status', 'Supplier', 'Description', 'Notes', 'Scenes', ...(showCost ? ['Cost', 'Currency'] : [])],
    rows: [...a.items].sort((x, y) => team(x.team_id).localeCompare(team(y.team_id)) || x.name.localeCompare(y.name)).map((i) => {
      const c = a.costs?.get(i.id)
      return [team(i.team_id), i.name, String(i.quantity), i.category, STATUS_LABEL[i.status], i.supplier, i.description, i.notes, i.all_scenes ? 'All' : sceneNums(i.id), ...(showCost ? [c ? String(c.amount) : '', c?.currency ?? ''] : [])]
    }),
  }
  return { title: `${title}, ${a.schedule.name}`, subtitle: `${formatRange(a.schedule.start_date, a.schedule.end_date)}. ${a.items.length} ${a.items.length === 1 ? 'line' : 'lines'}, ${a.items.reduce((n, i) => n + i.quantity, 0)} in all.${showCost ? '' : ' Cost is not included.'}`, meta: meta(a.project), size: a.size, blocks, csv, footer: `${a.project}, ${title.toLowerCase()}, ${a.schedule.name}` }
}

export function scheduleReport(a: { project: string; size: Paper; schedule: Schedule; days: ShootDay[]; placements: Placement[]; shotPlacements: ShotPlacement[]; shots: Shot[]; scenes: Scene[]; castOf: (s: Scene) => string[]; pagesOf: (s: Scene) => string }): Report {
  const csvRows: string[][] = []
  const blocks: Block[] = a.days.map((d, i) => {
    const entries = dayEntries(d.id, a.placements, a.shotPlacements, a.shots)
    const rows = entries.map((e) => ({ e, s: a.scenes.find((x) => x.id === e.scene_id) })).filter((x): x is { e: typeof entries[number]; s: Scene } => Boolean(x.s)).map(({ e, s }) => {
      const hp = headingParts(s.heading); const total = a.shots.filter((x) => x.scene_id === s.id).length
      const part = total > 0 && e.shot_ids.length < total ? ` (${e.shot_ids.length} of ${total} shots)` : ''
      return [num(s, a.scenes), s.heading + part, `${hp.ie} ${hp.tod}`.trim(), a.pagesOf(s), a.castOf(s).join(', ')]
    })
    for (const r of rows) csvRows.push([String(i + 1), d.day_date, d.location, d.notes, ...r])
    return { heading: `Day ${i + 1}  ${formatDate(d.day_date, true)}`, sub: [d.location && `Location: ${d.location}`, d.notes && `Notes: ${d.notes}`].filter(Boolean).join('   '), cols: [{ label: 'Sc', w: 6 }, { label: 'Heading', w: 34 }, { label: 'I/E D/N', w: 12 }, { label: 'Pages', w: 8 }, { label: 'Cast', w: 26 }], rows, empty: 'No scenes on this day.' }
  })
  const placed = scenesOnAnyDay(a.placements, a.shotPlacements, a.shots)
  const left = a.scenes.filter((s) => s.status === 'active' && !placed.has(s.id))
  if (left.length) blocks.push({ heading: 'Not scheduled', cols: [{ label: 'Sc', w: 6 }, { label: 'Heading', w: 60 }], rows: left.map((s) => [num(s, a.scenes), s.heading]) })
  for (const s of left) csvRows.push(['', '', '', '', num(s, a.scenes), s.heading, '', '', ''])
  const csv = { head: ['Day', 'Date', 'Location', 'Day notes', 'Scene', 'Heading', 'Interior or exterior and time of day', 'Pages', 'Cast'], rows: csvRows }
  return { title: `Schedule, ${a.schedule.name}`, subtitle: formatRange(a.schedule.start_date, a.schedule.end_date), meta: meta(a.project), size: a.size, blocks, csv, footer: `${a.project}, schedule` }
}

export function shotsReport(a: { project: string; size: Paper; scenes: Scene[]; shots: Shot[]; teams: Team[] }): Report {
  const blocks: Block[] = a.scenes.filter((s) => s.status === 'active').map((s) => {
    const list = a.shots.filter((x) => x.scene_id === s.id)
    return {
      heading: `${num(s, a.scenes)}  ${s.heading || 'No heading'}`,
      cols: [{ label: 'Shot', w: 7 }, { label: 'Size', w: 12 }, { label: 'Description', w: 25 }, { label: 'Lens / move', w: 14 }, { label: 'Time', w: 7 }, { label: 'OK take', w: 7 }, { label: 'Flags', w: 7 }, { label: 'Status', w: 8 }],
      rows: list.map((x, n) => [shotLabel(s, a.scenes.indexOf(s), n + 1), sizeName(x.size), x.description || x.action, [x.lens, x.movement].filter(Boolean).join(', '), timeText(x.minutes), x.ok_take, [x.silent && 'SILENT'].filter(Boolean).join(' '), STATUS_TEXT[x.status]]),
      empty: 'No shots yet.',
    }
  })
  const team = (id: string) => a.teams.find((t) => t.id === id)?.name ?? ''
  const csvRows = a.scenes.filter((s) => s.status === 'active').flatMap((s) => a.shots.filter((x) => x.scene_id === s.id).map((x, n) => [
    num(s, a.scenes), s.heading, shotLabel(s, a.scenes.indexOf(s), n + 1), STATUS_TEXT[x.status], sizeName(x.size), x.shot_type, x.lens, x.movement, x.description, x.action,
    x.minutes === null ? '' : String(x.minutes), x.ok_take, x.silent ? 'Yes' : '', team(x.team_id), x.notes]))
  const csv = { head: ['Scene', 'Scene heading', 'Shot', 'Status', 'Size', 'Type', 'Lens', 'Movement', 'Description', 'Action', 'Minutes to shoot', 'OK take', 'Silent', 'Owning team', 'Notes'], rows: csvRows }
  return { title: 'Shot list', subtitle: `${a.shots.length} shots. Storyboard pictures are in the storyboard PDF.`, meta: meta(a.project), size: a.size, blocks, csv, footer: `${a.project}, shot list` }
}

/** Locations by status. Contact people only for those who may see them. */
export function locationsReport(a: { project: string; size: Paper; data: LocationsData; scenes: Scene[]; withContacts: boolean; pictures?: PicGroup[] }): Report {
  const sceneNums = (id: string) => (a.data.scenes.get(id) ?? []).map((l) => { const s = a.scenes.find((x) => x.id === l.scene_id); return s ? num(s, a.scenes) + (l.rank === 'alternate' ? ' (alt)' : '') : '' }).filter(Boolean).join(', ')
  const dates = (id: string) => (a.data.avail.get(id) ?? []).map((v) => `${AVAIL_LABEL[v.kind]} ${v.start_date === v.end_date ? v.start_date : v.start_date + ' to ' + v.end_date}`).join('; ')
  const cols = [
    { label: 'Location', w: 18 }, { label: 'Address and details', w: 28 }, { label: 'Scenes', w: 9 }, { label: 'Dates', w: 14 },
    ...(a.withContacts ? [{ label: 'Contact', w: 16 }] : []),
  ]
  const row = (id: string) => {
    const l = a.data.locs.find((x) => x.id === id)!
    const c = a.data.contacts.get(id)
    const detail = [l.address, l.parking && `Parking: ${l.parking}`, l.access_restrictions && `Access: ${l.access_restrictions}`, l.hospital && `Hospital: ${l.hospital}`, l.permit_required && (l.permit_status === 'approved' ? 'Permit: approved' : 'Permit: needed')].filter(Boolean).join('\n')
    return [l.name + (l.kind ? `\n${l.kind}` : ''), detail, sceneNums(id), dates(id),
      ...(a.withContacts ? [c ? [c.name, c.phone, c.email].filter(Boolean).join('\n') : ''] : [])]
  }
  const blocks: Block[] = STATUSES.map((s) => ({ heading: LOC_STATUS[s], cols, rows: a.data.locs.filter((l) => l.status === s).map((l) => row(l.id)), empty: 'None.' }))
    .filter((b) => b.rows.length > 0)
  if (!blocks.length) blocks.push({ cols, rows: [], empty: 'No locations yet.' })
  const sub = [a.withContacts ? '' : 'Contact people are not included.'].filter(Boolean).join(' ')
  const csvRows = STATUSES.flatMap((st) => a.data.locs.filter((l) => l.status === st)).map((l) => {
    const c = a.data.contacts.get(l.id)
    return [l.name, l.kind, l.int_ext, LOC_STATUS[l.status], l.address, l.lat === null ? '' : String(l.lat), l.lng === null ? '' : String(l.lng), l.parking, l.access_restrictions, l.hospital,
      l.permit_required ? (PERMIT_LABEL[l.permit_status] ?? '') : 'Not needed', l.permit_no, sceneNums(l.id), dates(l.id), l.notes, (l.links ?? []).map((k) => k.label ? `${k.label}: ${k.url}` : k.url).join(' | '),
      ...(a.withContacts ? [c?.name ?? '', c?.role ?? '', c?.phone ?? '', c?.email ?? ''] : [])]
  })
  const csv = { head: ['Location', 'Type', 'Interior or exterior', 'Status', 'Address', 'Latitude', 'Longitude', 'Parking', 'Access limits', 'Nearest hospital', 'Permit', 'Permit number', 'Scenes', 'Dates', 'Notes', 'Links', ...(a.withContacts ? ['Contact name', 'Contact role', 'Contact phone', 'Contact email'] : [])], rows: csvRows }
  return { title: 'Locations', subtitle: sub || undefined, meta: meta(a.project), size: a.size, blocks, csv, pictures: a.pictures, footer: `${a.project}, locations` }
}

export function propsReport(a: { project: string; size: Paper; props: { id: string; team_id: string; name: string; description: string; quantity: number; all_scenes: boolean }[]; links: Map<string, string[]>; scenes: Scene[]; teams: Team[] }): Report {
  const sceneNums = (p: { id: string; all_scenes: boolean }) => p.all_scenes ? 'All' : (a.links.get(p.id) ?? []).map((sid) => { const s = a.scenes.find((x) => x.id === sid); return s ? num(s, a.scenes) : '' }).filter(Boolean).join(', ')
  const cols = [{ label: 'Prop', w: 24 }, { label: 'Qty', w: 6, align: 'right' as const }, { label: 'Description', w: 40 }, { label: 'Scenes', w: 20 }]
  const rows = [...a.props].sort((x, y) => x.name.localeCompare(y.name)).map((p) => [p.name, String(p.quantity), p.description, sceneNums(p)])
  const blocks: Block[] = [{ cols, rows, empty: 'No props yet.' }]
  const team = (id: string) => a.teams.find((t) => t.id === id)?.name ?? ''
  const csv = { head: ['Prop', 'Quantity', 'Description', 'Scenes', 'Team'], rows: [...a.props].sort((x, y) => x.name.localeCompare(y.name)).map((p) => [p.name, String(p.quantity), p.description, sceneNums(p), team(p.team_id)]) }
  return { title: 'Props', subtitle: `${a.props.length} ${a.props.length === 1 ? 'prop' : 'props'}.`, meta: meta(a.project), size: a.size, blocks, csv, footer: `${a.project}, props` }
}

/** Makeup and hair: one row per look, with its cast, scenes, time and description. */
export function makeupHairReport(a: { project: string; size: Paper; data: LooksData; people: CrewRow[]; scenes: Scene[] }): Report {
  const nameOf = (id: string) => a.people.find((p) => p.id === id)?.name || 'Not named'
  const castOf = (l: Look) => (a.data.people.get(l.id) ?? []).map(nameOf).sort((x, y) => x.localeCompare(y)).join(', ')
  const sceneNums = (l: Look) => l.all_scenes ? 'All' : (a.data.scenes.get(l.id) ?? []).map((sid) => { const s = a.scenes.find((x) => x.id === sid); return s ? num(s, a.scenes) : '' }).filter(Boolean).join(', ')
  const cols = [{ label: 'Look', w: 22 }, { label: 'Cast', w: 18 }, { label: 'Scenes', w: 14 }, { label: 'Time', w: 9 }, { label: 'Description', w: 40 }]
  const rows = [...a.data.looks].sort((x, y) => x.name.localeCompare(y.name)).map((l) => [l.name, castOf(l) || 'Any actor', sceneNums(l), minutesText(l.minutes), l.description])
  const n = a.data.looks.length
  return { title: 'Makeup and hair', subtitle: `${n} ${n === 1 ? 'look' : 'looks'}.`, meta: meta(a.project), size: a.size, blocks: [{ cols, rows, empty: 'No looks yet.' }], footer: `${a.project}, makeup and hair`,
    csv: { head: ['Look', 'Cast', 'Scenes', 'Minutes', 'Description', 'Notes'], rows: [...a.data.looks].sort((x, y) => x.name.localeCompare(y.name)).map((l) => [l.name, castOf(l) || 'Any actor', sceneNums(l), l.minutes === null ? '' : String(l.minutes), l.description, l.notes]) } }
}
