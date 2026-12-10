import { locationLine, type SheetSnapshot } from './callsheets'
import { formatDate } from './schedule'
import { googleMapsUrl } from './locations'

export interface PdfOptions { size: 'a4'; sentBy: string; sentAt: string | null; draft?: boolean; locked?: boolean }

const time = (iso: string | null) => (iso ? new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '')

type Doc = import('jspdf').jsPDF
const INK = 0, GREY = 95, LINE = 190, TINT = 238

/** A small padlock: closed when the call sheet is locked, open when it is not. Drawn at x, y (top left) in one shade of grey (0 black, 255 white). */
function padlock(doc: Doc, x: number, y: number, locked: boolean, shade: number) {
  doc.setDrawColor(shade,shade,shade); doc.setFillColor(shade,shade,shade); doc.setLineWidth(0.6)
  if (locked) doc.roundedRect(x + 1.1, y, 3.3, 3.8, 1.3, 1.3, 'S')
  else doc.roundedRect(x + 2.4, y - 1.2, 3.3, 3.8, 1.3, 1.3, 'S')
  doc.rect(x, y + 2.8, 5.5, 4.2, 'F')
}

/** A plain, printable call sheet for A4: a black title band, boxed key facts, then ruled tables on one grid. Black, white and grey only. */
export async function callSheetPdf(s: SheetSnapshot, o: PdfOptions): Promise<Blob> {
  const { jsPDF } = await import('jspdf')
  const doc = new jsPDF({ unit: 'mm', format: o.size })
  const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight()
  const M = 15, right = W - M, usable = W - 2 * M, TOP = 16, BOTTOM = H - 18
  let y = TOP
  const font = (bold: boolean, size: number, shade = INK, italic = false) => { doc.setFont('helvetica', bold ? 'bold' : italic ? 'italic' : 'normal'); doc.setFontSize(size); doc.setTextColor(shade,shade,shade) }
  const n = (t: string | undefined | null) => (t ?? '').normalize('NFC')   // a letter and its accent stored apart (u + dots) prints as two marks otherwise
  const fit = (t: string, w: number, bold = false, size = 9) => { font(bold, size); return doc.splitTextToSize(n(t), w) as string[] }
  const need = (h: number) => { if (y + h > BOTTOM) { doc.addPage(); y = TOP } }
  const label = (t: string, x: number, yy: number, align: 'left' | 'right' = 'left') => { font(true, 6.8, GREY); doc.text(t.toUpperCase(), x, yy, { align, charSpace: 0.25 }) }
  const hair = (yy: number, shade = LINE, w = 0.15) => { doc.setDrawColor(shade,shade,shade); doc.setLineWidth(w); doc.line(M, yy, right, yy) }
  const link = (t: string, x: number, yy: number, url: string, size = 8, alignRight = false) => {
    font(false, size); if (alignRight) x -= doc.getTextWidth(t)
    doc.textWithLink(t, x, yy, { url }); const w = doc.getTextWidth(t)
    doc.setDrawColor(INK,INK,INK); doc.setLineWidth(0.15); doc.line(x, yy + 0.7, x + w, yy + 0.7)
  }
  const section = (t: string, minBelow = 14) => {
    need(minBelow + 12); y += 6.5
    font(true, 9.5); doc.text(t.toUpperCase(), M, y, { charSpace: 0.5 })
    y += 2; doc.setDrawColor(INK,INK,INK); doc.setLineWidth(0.6); doc.line(M, y, right, y); y += 1.2
  }
  /** Column header row on a light tint. */
  const head = (cols: [string, number][]) => {
    doc.setFillColor(TINT,TINT,TINT); doc.rect(M, y, usable, 6.4, 'F')
    cols.forEach(([t, x]) => label(t, x, y + 4.3)); y += 6.4
  }

  // Title band
  const BAND = 32
  doc.setFillColor(INK,INK,INK); doc.rect(0, 0, W, BAND, 'F')
  font(true, 25, 255); doc.text('CALL SHEET', M, 16, { charSpace: 0.8 })
  font(true, 10.5, 255); doc.text(n(s.project), M, 23.5)
  font(false, 8.5, 215); doc.text(n(s.schedule), M, 28.2)
  padlock(doc, right - 21, 7.3, !!o.locked, 255)
  font(true, 7.5, 255); doc.text(o.locked ? 'LOCKED' : 'UNLOCKED', right, 12.2, { align: 'right' })
  font(true, 13, 255); doc.text(`Shoot day ${s.day_no} of ${s.day_count}`, right, 20.2, { align: 'right' })
  font(false, 10, 255); doc.text(formatDate(s.date, true), right, 26.4, { align: 'right' })
  y = BAND + 6.5
  const many = (s.locations?.length ?? 0) > 1
  font(false, 8, GREY)
  doc.text(o.draft ? 'NOT PUBLISHED' : n(`Published${o.sentAt ? ' ' + time(o.sentAt) : ''}${o.sentBy ? ` by ${o.sentBy}` : ''}`), M, y)
  if (many) { font(true, 8.5); doc.text(`MULTIPLE LOCATIONS: ${s.locations!.length}`, right, y, { align: 'right' }) }
  y += 4

  // Key facts: three boxes of equal height
  const gap = 4, bw = [48, (usable - 48 - 2 * gap) / 2, (usable - 48 - 2 * gap) / 2]
  const bx = [M, M + bw[0] + gap, M + bw[0] + bw[1] + 2 * gap]
  const calls = [s.general_call || 'Not set', locationLine(s) || 'Not set', s.hospital || 'Not set']
  const texts = calls.map((c, i) => fit(c, bw[i] - 8, true, i === 0 ? 27 : 10))
  const hosp = Boolean(s.hospital?.trim()), shoot = Boolean(s.shoot_start || s.shoot_end)
  const boxH = Math.max(28, 15 + (Math.max(texts[1].length, texts[2].length) - 1) * 4.6 + (hosp ? 7 : 3))
  need(boxH + 4)
  const labels = ['General call', 'Location', 'Nearest hospital']
  doc.setDrawColor(INK,INK,INK); doc.setLineWidth(0.4)
  bx.forEach((x, i) => {
    doc.rect(x, y, bw[i], boxH)
    label(labels[i], x + 4, y + 6)
    if (i === 0) {
      font(true, 27); doc.text(texts[0], x + 4, y + 17)
      if (shoot) { font(false, 7.5, GREY); doc.text(n(`Shooting ${s.shoot_start || '-'} to ${s.shoot_end || '-'}`), x + 4, y + boxH - 4) }
    } else {
      font(true, 10); doc.text(texts[i], x + 4, y + 12.5, { lineHeightFactor: 1.25 })
      if (i === 2 && hosp) link('Open in Maps', x + 4, y + 12.5 + texts[2].length * 4.6 + 1, googleMapsUrl(s.hospital.trim()), 8)
    }
  })
  y += boxH

  // Locations
  if (s.locations?.length) {
    section(s.locations.length > 1 ? 'Locations' : 'Location')
    if (many) {
      const b = s.locations.find((l) => l.base)
      y += 4.5; font(false, 8.5, GREY); doc.text(n(`This day is shot in ${s.locations.length} places. Unit base: ${b?.code} ${b?.name}. Each scene shows its location letter.`), M, y); y += 1.5
    }
    s.locations.forEach((l) => {
      const rows = ([['Address', l.address], ['Parking and unit base', l.parking], ['Access and restrictions', l.access], ['Nearest hospital', l.hospital, l.hospital_map_url], ['Weather', l.weather]] as [string, string, string?][]).filter((r) => r[1])
      const sceneNums = many ? l.scene_ids.map((id) => s.scenes.find((x) => x.id === id)?.number).filter(Boolean).join(', ') : ''
      const wraps = rows.map((r) => fit(r[1], usable - 46 - (r[2] ? 28 : 0), false, 9))
      need(12 + wraps.reduce((a, w) => a + w.length * 4.3 + 1.2, 0) + (sceneNums ? 5 : 0))
      y += 6
      let tx = M
      if (many) { doc.setFillColor(INK,INK,INK); doc.rect(M, y - 4.6, 6.4, 6.4, 'F'); font(true, 9.5, 255); doc.text(n(l.code), M + 3.2, y + 0.1, { align: 'center' }); tx = M + 9 }
      font(true, 11); doc.text(n(l.name), tx, y)
      if (many && l.base) {
        const nx = tx + doc.getTextWidth(n(l.name)) + 3; font(true, 6.5); const tw = doc.getTextWidth('UNIT BASE') + 4
        doc.setDrawColor(INK,INK,INK); doc.setLineWidth(0.3); doc.rect(nx, y - 3.9, tw + 1.2, 5); doc.text('UNIT BASE', nx + 2.1, y - 0.5, { charSpace: 0.2 })
      }
      link('Open in Maps', right, y, l.map_url, 8, true)
      y += 2.2; hair(y); y += 1.2
      rows.forEach((r, k) => {
        label(r[0], M + 3, y + 3.6)
        font(false, 9); doc.text(wraps[k], M + 46, y + 3.7, { lineHeightFactor: 1.3 })
        if (r[2]) link('Open in Maps', right, y + 3.7, r[2], 8, true)
        y += wraps[k].length * 4.3 + 1.2
      })
      if (sceneNums) { label('Scenes', M + 3, y + 3.6); font(true, 9); doc.text(sceneNums, M + 46, y + 3.7); y += 5 }
    })
    if (s.locations.some((l) => l.weather)) { y += 3.5; font(false, 7, GREY, true); doc.text('Weather data from MET Norway', M, y); y += 0.5 }
  }

  // Scenes
  section('Scenes')
  const sx = [M + 2, M + 17, M + 96, M + 117, M + 134]
  head([['Sc', sx[0]], ['Heading', sx[1]], ['I/E  D/N', sx[2]], ['Pages', sx[3]], ['Cast', sx[4]]])
  if (!s.scenes.length) { y += 5; font(false, 9, GREY); doc.text('No scenes are on this shoot day.', M + 2, y); y += 1.5 }
  for (const sc of s.scenes) {
    const hd = fit(sc.heading + (sc.partial ? ` (${sc.partial})` : ''), 74), cast = fit(sc.cast.join(', '), right - sx[4] - 1)
    const h = Math.max(hd.length, cast.length) * 4.3 + 3
    need(h); const base = y + 5
    font(true, 9.5); doc.text(n(sc.number + (sc.loc ? ' ' + sc.loc : '')), sx[0], base)
    font(false, 9); doc.text(hd, sx[1], base, { lineHeightFactor: 1.3 }); doc.text(n(`${sc.ie} ${sc.tod}`.trim()) || '-', sx[2], base); doc.text(n(sc.pages) || '-', sx[3], base); doc.text(cast, sx[4], base, { lineHeightFactor: 1.3 })
    y += h; hair(y)
  }

  // Cast
  section('Cast')
  const cx = [M + 2, M + 64, M + 128, M + 152]
  head([['Character', cx[0]], ['Actor', cx[1]], ['Make-up', cx[2]], ['Call', cx[3]]])
  if (!s.cast.length) { y += 5; font(false, 9, GREY); doc.text('No cast is listed for these scenes in the breakdown.', M + 2, y); y += 1.5 }
  for (const c of s.cast) {
    const h = c.look ? 12 : 7.4; need(h); const base = y + 5
    font(true, 9.5); doc.text(fit(c.character, 58, true, 9.5)[0] ?? '', cx[0], base)
    font(false, 9.5); doc.text(n(c.actor) || 'Not cast yet', cx[1], base); doc.text(n(c.makeup) || '-', cx[2], base); doc.text(n(c.call || s.general_call) || '-', cx[3], base)
    if (c.look) { font(false, 8, GREY, true); doc.text(fit('Look: ' + c.look, 120, false, 8)[0] ?? '', cx[0], base + 4.1) }
    y += h; hair(y)
  }

  // Crew
  section('Crew')
  const kx = [M + 6, M + 72, M + 152]
  head([['Role', kx[0]], ['Name', kx[1]], ['Call', kx[2]]])
  for (const d of s.crew) {
    need(18); doc.setFillColor(250,250,250); doc.rect(M, y, usable, 6, 'F')
    font(true, 8.5); doc.text(n(d.department).toUpperCase(), M + 2, y + 4.2, { charSpace: 0.3 }); y += 6; hair(y)
    for (const p of d.people) {
      need(7); const base = y + 4.8
      font(false, 9.5); doc.text(n(p.role) || '-', kx[0], base); font(true, 9.5); doc.text(n(p.name), kx[1], base); font(false, 9.5); doc.text(n(p.call || s.general_call) || '-', kx[2], base)
      y += 7; hair(y)
    }
  }
  if (!s.crew.length) { y += 5; font(false, 9, GREY); doc.text('No crew are listed yet.', M + 2, y); y += 1.5 }

  if (s.notes.trim()) {
    section('Notes', 10); y += 4.5; font(false, 9.5)
    for (const l of fit(s.notes, usable, false, 9.5)) { need(5); doc.text(l, M, y); y += 4.7 }
  }

  const pages = doc.getNumberOfPages()
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p)
    if (p > 1) { font(true, 7.5, GREY); doc.text(n(`CALL SHEET   ${s.project}   Shoot day ${s.day_no} of ${s.day_count}`).toUpperCase(), M, 9, { charSpace: 0.25 }); doc.text(o.locked ? 'LOCKED' : 'UNLOCKED', right, 9, { align: 'right' }); hair(11.5, INK, 0.3) }
    hair(H - 12.5, INK, 0.3)
    font(false, 8, GREY); doc.text(n(`${s.project}, shoot day ${s.day_no}`), M, H - 8); doc.text(`Page ${p} of ${pages}`, right, H - 8, { align: 'right' })
  }
  return doc.output('blob')
}
