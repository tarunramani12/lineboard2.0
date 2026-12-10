import { locationLine, type SheetSnapshot } from './callsheets'
import { formatDate } from './schedule'
import { googleMapsUrl } from './locations'

export interface PdfOptions { size: 'a4'; sentBy: string; sentAt: string | null; draft?: boolean; locked?: boolean }

const time = (iso: string | null) => (iso ? new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '')

/** A small padlock in the top right corner of a page: closed when the call sheet is locked, open when it is not, with its word beside it. */
function padlock(doc: import('jspdf').jsPDF, right: number, locked: boolean) {
  const x = right - 5.5
  doc.setDrawColor(0, 0, 0); doc.setFillColor(0, 0, 0); doc.setLineWidth(0.6)
  if (locked) doc.roundedRect(x + 1.1, 3.4, 3.3, 3.8, 1.3, 1.3, 'S')       // closed shackle
  else doc.roundedRect(x + 2.4, 2.2, 3.3, 3.8, 1.3, 1.3, 'S')              // open shackle, lifted and turned aside
  doc.rect(x, 6.2, 5.5, 4.2, 'F')
  doc.setFont('helvetica', 'bold'); doc.setFontSize(7)
  doc.text(locked ? 'LOCKED' : 'UNLOCKED', x - 2, 9.6, { align: 'right' })
}

/** A plain, printable call sheet. Black on white, changed lines carry a star, and it is made for A4. */
export async function callSheetPdf(s: SheetSnapshot, o: PdfOptions): Promise<Blob> {
  const { jsPDF } = await import('jspdf')
  const doc = new jsPDF({ unit: 'mm', format: o.size })
  const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight()
  const M = 14, right = W - M, usable = W - 2 * M
  let y = M
  const star = (_k: string) => ''   // no revisions any more, so no changed-line marks
  const fit = (t: string, w: number) => doc.splitTextToSize(t || '', w) as string[]
  const need = (h: number) => { if (y + h > H - 16) { doc.addPage(); y = M } }
  const rule = () => { doc.setDrawColor(0); doc.setLineWidth(0.2); doc.line(M, y, right, y); y += 2 }
  const heading = (t: string) => { need(16); y += 6; doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.text(t.toUpperCase(), M, y); y += 1.5; rule() }

  doc.setFont('helvetica', 'bold'); doc.setFontSize(18); doc.text('CALL SHEET', M, y + 5)
  doc.setFontSize(10); doc.text(s.project, right, y + 2, { align: 'right' })
  doc.setFont('helvetica', 'normal'); doc.text(s.schedule, right, y + 7, { align: 'right' })
  y += 12
  doc.setFont('helvetica', 'bold'); doc.setFontSize(12)
  doc.text(`Shoot day ${s.day_no} of ${s.day_count}   ${star('date')}${formatDate(s.date, true)}`, M, y)
  const many = (s.locations?.length ?? 0) > 1
  if (many) doc.text(`MULTIPLE LOCATIONS: ${s.locations!.length}`, right, y, { align: 'right' })
  y += 5
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9)
  const status = o.draft ? 'NOT PUBLISHED' : `Published${o.sentAt ? ' ' + time(o.sentAt) : ''}${o.sentBy ? ` by ${o.sentBy}` : ''}`
  doc.text(status, M, y); y += 3; rule()

  const col = usable / 3
  const boxes: [string, string][] = [[`${star('general_call')}General call`, s.general_call || 'Not set'], [`${star('location')}Location`, locationLine(s) || 'Not set'], [`${star('hospital')}Nearest hospital`, s.hospital || 'Not set']]
  const top = y + 1
  let tall = 0
  boxes.forEach(([label, value], i) => {
    const x = M + i * col
    doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.text(label.toUpperCase(), x, top + 3)
    doc.setFont('helvetica', 'bold'); doc.setFontSize(i === 0 ? 20 : 10)
    const lines = fit(value, col - 4); doc.text(lines, x, top + (i === 0 ? 11 : 8)); tall = Math.max(tall, (i === 0 ? 11 : 8) + (lines.length - 1) * 4.5)
    if (i === 2 && s.hospital?.trim()) {
      const ly = top + 8 + (lines.length - 1) * 4.5 + 4.5
      doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(0, 0, 238); doc.textWithLink('Open in Maps', x, ly, { url: googleMapsUrl(s.hospital.trim()) }); doc.setTextColor(0, 0, 0)
      tall = Math.max(tall, ly - top)
    }
  })
  if (s.shoot_start || s.shoot_end) {
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8)
    doc.text(`${star('shoot_start')}${star('shoot_end')}Shooting ${s.shoot_start || '-'} to ${s.shoot_end || '-'}`, M, top + tall + 4.5); tall += 5
  }
  y = top + tall + 4; rule()

  if (s.locations?.length) {
    heading(s.locations.length > 1 ? 'Locations' : 'Location')
    doc.setFontSize(9)
    if (many) { const b = s.locations.find((l) => l.base); doc.setFont('helvetica', 'normal'); doc.text(`This day is shot in ${s.locations.length} places. Unit base: ${b?.code} ${b?.name}. Each scene shows its location letter.`, M, y + 3.5); y += 6 }
    for (const l of s.locations) {
      const lines: [string, string, string?][] = [
        ['Address', l.address, l.map_url], ['Parking and unit base', l.parking], ['Access and restrictions', l.access], ['Nearest hospital', l.hospital, l.hospital_map_url], ['Weather', l.weather],
      ].filter((r) => r[1]) as [string, string, string?][]
      const sceneNums = s.locations.length > 1 ? l.scene_ids.map((id) => s.scenes.find((x) => x.id === id)?.number).filter(Boolean).join(', ') : ''
      need(8 + lines.length * 5.5)
      doc.setFont('helvetica', 'bold'); doc.setFontSize(10)
      doc.text(`${star('loc:' + l.id)}${many ? l.code + '  ' : ''}${l.name}${many && l.base ? '  (UNIT BASE)' : ''}`, M, y + 4)
      doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(0, 0, 238)
      doc.textWithLink('Open in Maps', right - 24, y + 4, { url: l.map_url }); doc.setTextColor(0, 0, 0)
      y += 6
      for (const [label, value, url] of lines) {
        const wrapped = fit(value, usable - 50); need(wrapped.length * 4.2 + 1)
        doc.setFont('helvetica', 'bold'); doc.setFontSize(8); doc.text(label.toUpperCase(), M + 4, y + 3.2)
        doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.text(wrapped, M + 50, y + 3.5)
        if (url && label === 'Nearest hospital') { doc.setTextColor(0, 0, 238); doc.textWithLink('Open in Maps', right - 24, y + 3.5, { url }); doc.setTextColor(0, 0, 0) }
        y += wrapped.length * 4.2 + 1
      }
      if (sceneNums) { doc.setFontSize(8.5); doc.text(`Scenes: ${sceneNums}`, M + 4, y + 3.2); y += 4.5 }
      y += 2
    }
    if (s.locations.some((l) => l.weather)) { doc.setFontSize(7.5); doc.setFont('helvetica', 'italic'); doc.text('Weather data from MET Norway', M, y + 2.5); y += 4; doc.setFont('helvetica', 'normal') }
  }

  heading('Scenes')
  doc.setFontSize(8)
  const sx = [M, M + 14, M + 92, M + 112, M + 128]
  doc.setFont('helvetica', 'bold'); ['SC', 'HEADING', 'I/E D/N', 'PAGES', 'CAST'].forEach((t, i) => doc.text(t, sx[i], y + 3)); y += 5
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9)
  if (!s.scenes.length) { doc.text('No scenes are on this shoot day.', M, y + 3); y += 6 }
  for (const sc of s.scenes) {
    const head = fit(sc.heading + (sc.partial ? ` (${sc.partial})` : ''), 76), cast = fit(sc.cast.join(', '), right - sx[4]); const h = Math.max(head.length, cast.length) * 4 + 2
    need(h); const m = star('scene:' + sc.id)
    doc.text(m + sc.number + (sc.loc ? ' ' + sc.loc : ''), sx[0], y + 3.5); doc.text(head, sx[1], y + 3.5); doc.text(`${sc.ie} ${sc.tod}`.trim(), sx[2], y + 3.5); doc.text(sc.pages, sx[3], y + 3.5); doc.text(cast, sx[4], y + 3.5)
    y += h
  }

  heading('Cast')
  doc.setFontSize(8); doc.setFont('helvetica', 'bold')
  const cx = [M, M + 62, M + 128, M + 154]; ;['CHARACTER', 'ACTOR', 'MAKE-UP', 'CALL'].forEach((t, i) => doc.text(t, cx[i], y + 3)); y += 5
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9)
  if (!s.cast.length) { doc.text('No cast is listed for these scenes in the breakdown.', M, y + 3); y += 6 }
  for (const c of s.cast) {
    need(c.look ? 10 : 6); doc.text(star('cast:' + c.id) + c.character, cx[0], y + 3.5); doc.text(c.actor || 'Not cast yet', cx[1], y + 3.5)
    doc.text(c.makeup || '-', cx[2], y + 3.5); doc.text(c.call || s.general_call || '-', cx[3], y + 3.5); y += 5.5
    if (c.look) { doc.setFont('helvetica', 'italic'); doc.setFontSize(8); doc.text(fit('Look: ' + c.look, 120)[0] ?? '', cx[0], y + 2); doc.setFont('helvetica', 'normal'); doc.setFontSize(9); y += 4 }
  }

  heading('Crew')
  for (const d of s.crew) {
    need(14); doc.setFont('helvetica', 'bold'); doc.setFontSize(9); doc.text(d.department, M, y + 3.5); y += 5.5
    doc.setFont('helvetica', 'normal')
    for (const p of d.people) { need(5.5); doc.text(star('crew:' + p.id) + p.role, M + 4, y + 3.5); doc.text(p.name, M + 66, y + 3.5); doc.text(p.call || s.general_call || '-', M + 154, y + 3.5); y += 5 }
    y += 1.5
  }
  if (!s.crew.length) { doc.setFontSize(9); doc.text('No crew are listed yet.', M, y + 3.5); y += 6 }

  if (s.notes.trim()) {
    heading(`${star('notes')}Notes`); doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5)
    for (const l of fit(s.notes, usable)) { need(5); doc.text(l, M, y + 3.5); y += 4.6 }
  }

  const pages = doc.getNumberOfPages()
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p); doc.setFont('helvetica', 'normal'); doc.setFontSize(8)
    doc.text(`${s.project}, shoot day ${s.day_no}`, M, H - 8); doc.text(`Page ${p} of ${pages}`, right, H - 8, { align: 'right' })
    padlock(doc, right, !!o.locked)
  }
  return doc.output('blob')
}
