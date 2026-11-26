import { dayTotals, takeLine, type ProgressInput, type ProgressReport, type ProgressShot } from './progress'
import { STATUS_TEXT, type ShotStatus } from './shots'

const DAY = (iso: string) => new Date(iso + 'T00:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })
const LONG = (iso: string) => new Date(iso + 'T00:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
const TAG: Record<ShotStatus, { ink: [number, number, number]; fill: [number, number, number] }> = {
  done: { ink: [26, 92, 42], fill: [227, 243, 230] }, dropped: { ink: [138, 27, 18], fill: [246, 227, 224] },
  skipped: { ink: [122, 86, 0], fill: [255, 243, 214] }, planned: { ink: [80, 80, 80], fill: [236, 236, 236] },
}

/** The progress report as an A4 PDF: totals, one table of days, then every shot grouped by scene with its takes and comment. */
export async function progressPdf(i: ProgressInput): Promise<Blob> {
  const { jsPDF } = await import('jspdf')
  const doc = new jsPDF({ unit: 'mm', format: 'a4' })
  const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight(), M = 14, R = W - M, U = W - 2 * M
  let y = M
  const need = (h: number) => { if (y + h > H - 16) { doc.addPage(); y = M } }
  const fit = (t: string, w: number) => doc.splitTextToSize(t || '', w) as string[]
  const reports = [...i.reports].sort((a, b) => a.report_date.localeCompare(b.report_date))
  const shotsOf = (r: ProgressReport): ProgressShot[] => i.shots.get(r.id) ?? []
  const all = reports.flatMap((r) => shotsOf(r))
  const tot = { days: reports.length, done: 0, dropped: 0, skipped: 0, total: 0, takes: 0, ok: 0, ng: 0 }
  for (const r of reports) { const t = dayTotals(shotsOf(r)); tot.done += t.done; tot.dropped += t.dropped; tot.skipped += t.skipped; tot.total += t.total; tot.takes += t.takes; tot.ok += t.ok; tot.ng += t.ng }
  const first = reports[0], last = reports[reports.length - 1]

  // ---- title
  doc.setFont('helvetica', 'bold'); doc.setFontSize(20); doc.text('PROGRESS REPORT', M, y + 6)
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.text(i.project, M, y + 11)
  doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.text(i.title, R, y + 2, { align: 'right' })
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9)
  doc.text(first && last ? `Wrapped days ${i.dayNoOf(first)} to ${i.dayNoOf(last)}, up to ${LONG(last.report_date)}` : 'No day has been wrapped yet', R, y + 7, { align: 'right' })
  doc.text(`Made ${(i.madeAt ?? new Date()).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}`, R, y + 12, { align: 'right' })
  y += 15; doc.setLineWidth(0.6); doc.line(M, y, R, y); y += 5
  doc.setFontSize(8.5); doc.setTextColor(90); doc.text(fit('For the edit. Every shot of every wrapped day, grouped by scene: what was shot, which takes were OK and NG, and the comments of the direction team.', U), M, y); doc.setTextColor(0); y += 8

  // ---- totals strip
  const boxes: [string, string][] = [[String(tot.days), 'Days wrapped'], [`${tot.done} / ${tot.total}`, 'Done of planned'], [String(tot.dropped), 'Dropped'], [String(tot.skipped), 'Skipped'], [String(tot.takes), `Takes, ${tot.ok} OK, ${tot.ng} NG`]]
  const bw = (U - 4 * 3) / 5
  boxes.forEach(([big, small], n) => {
    const x = M + n * (bw + 3)
    doc.setLineWidth(0.3); doc.rect(x, y, bw, 15)
    doc.setFont('helvetica', 'bold'); doc.setFontSize(13); doc.text(big, x + 2.5, y + 7)
    doc.setFont('helvetica', 'normal'); doc.setFontSize(6.5); doc.setTextColor(90); doc.text(small.toUpperCase(), x + 2.5, y + 12, { maxWidth: bw - 4 }); doc.setTextColor(0)
  })
  y += 21

  // ---- the days
  const heading = (t: string) => { need(14); doc.setFont('helvetica', 'bold'); doc.setFontSize(9); doc.text(t.toUpperCase(), M, y); y += 1.5; doc.setLineWidth(0.3); doc.line(M, y, R, y); y += 3 }
  heading('Days')
  const cols: [string, number, boolean][] = [['Day', 9, false], ['Date', 24, false], ['Call', 12, false], ['Wrap', 12, false], ['Scenes', 14, true], ['Done', 12, true], ['Drop', 12, true], ['Skip', 12, true], ['Takes', 13, true], ['OK', 9, true], ['NG', 9, true], ['Rolls', 44, false]]
  const xs: number[] = []; { let x = M; for (const c of cols) { xs.push(x); x += c[1] } }
  const cell = (n: number, t: string) => { const [, w, right] = cols[n]; right ? doc.text(t, xs[n] + w - 1, y, { align: 'right' }) : doc.text(fit(t, w - 1)[0] ?? '', xs[n] + 1, y) }
  doc.setFontSize(6.8); doc.setTextColor(90); doc.setFont('helvetica', 'bold'); cols.forEach((c, n) => cell(n, c[0].toUpperCase())); doc.setTextColor(0); y += 1.5; doc.setLineWidth(0.3); doc.line(M, y, R, y); y += 3.6
  doc.setFont('helvetica', 'normal'); doc.setFontSize(8)
  for (const r of reports) {
    need(6); const t = dayTotals(shotsOf(r))
    ;[String(i.dayNoOf(r)), DAY(r.report_date), r.general_call, r.wrap_time, String(t.scenes), String(t.done), String(t.dropped), String(t.skipped), String(t.takes), String(t.ok), String(t.ng), t.rolls].forEach((v, n) => cell(n, v))
    y += 1.4; doc.setDrawColor(190); doc.setLineWidth(0.15); doc.line(M, y, R, y); doc.setDrawColor(0); y += 3.8
  }
  const withNotes = reports.filter((r) => r.notes.trim())
  if (withNotes.length) {
    y += 2; doc.setFontSize(8)
    for (const r of withNotes) { const lines = fit(`Day ${i.dayNoOf(r)}: ${r.notes}`, U); need(lines.length * 3.6 + 1); doc.setFont('helvetica', 'italic'); doc.text(lines, M, y); y += lines.length * 3.6 + 1 }
  }

  // ---- scenes and shots
  y += 3; heading('Scenes and shots')
  const sceneOrder = new Map(i.scenes.map((s) => [s.id, s.sort_order]))
  const groups = new Map<string, { label: string; heading: string; order: number; items: { r: ProgressReport; s: ProgressShot }[] }>()
  for (const r of reports) for (const s of shotsOf(r)) {
    const key = s.scene_id ?? `label:${s.scene_label}`
    const sc = i.scenes.find((x) => x.id === s.scene_id)
    const g = groups.get(key) ?? { label: s.scene_label || sc?.display_number || '', heading: sc?.heading ?? '', order: sceneOrder.get(s.scene_id ?? '') ?? 9999, items: [] }
    g.items.push({ r, s }); groups.set(key, g)
  }
  if (!all.length) { doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.text('No shots have been reported yet.', M, y + 3); y += 8 }
  for (const g of [...groups.values()].sort((a, b) => a.order - b.order)) {
    need(30)
    const days = [...new Set(g.items.map((x) => i.dayNoOf(x.r)))].sort((a, b) => a - b).map(String)
    doc.setFillColor(0, 0, 0); doc.rect(M, y, U, 6.5, 'F'); doc.setTextColor(255)
    doc.setFont('helvetica', 'bold'); doc.setFontSize(9); doc.text(`${g.label}   ${g.heading || 'No heading'}`.trim(), M + 2.5, y + 4.4)
    doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.text(`shot on day ${days.join(' and ')}`, R - 2.5, y + 4.4, { align: 'right' }); doc.setTextColor(0)
    y += 6.5
    for (const { r, s } of g.items) {
      const comment = s.comment.trim() ? fit(s.comment, U - 10) : []
      const desc = fit([s.is_pickup ? 'Pickup' : '', s.size, s.description].filter(Boolean).join(' · ') || 'No description', 100)
      const meta = metaLine(s)
      const h = 4 + desc.length * 4 + (s.takes.length || s.outcome === 'done' ? 5 : 5) + (meta ? 4 : 0) + Math.max(comment.length, 1) * 3.9 + 3
      need(h)
      const top = y
      doc.setFont('helvetica', 'bold'); doc.setFontSize(9); doc.text(s.label || '-', M + 2.5, y + 4.5)
      doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.text(desc, M + 16, y + 4.5)
      // the status tag and the day
      const tag = STATUS_TEXT[s.outcome].toUpperCase(), tw = doc.getTextWidth(tag) * 0.78 + 4
      doc.setFont('helvetica', 'bold'); doc.setFontSize(6.8)
      const dayText = `Day ${i.dayNoOf(r)} · ${DAY(r.report_date)}`
      doc.setFont('helvetica', 'normal'); doc.setFontSize(8); const dw = doc.getTextWidth(dayText)
      doc.text(dayText, R - 2.5, y + 4.5, { align: 'right' })
      const tx = R - 2.5 - dw - 3 - tw
      doc.setFillColor(...TAG[s.outcome].fill); doc.setDrawColor(...TAG[s.outcome].ink); doc.setLineWidth(0.25); doc.rect(tx, y + 1.4, tw, 4.4, 'FD')
      doc.setTextColor(...TAG[s.outcome].ink); doc.setFont('helvetica', 'bold'); doc.setFontSize(6.8); doc.text(tag, tx + tw / 2, y + 4.6, { align: 'center' }); doc.setTextColor(0); doc.setDrawColor(0)
      y += 4 + desc.length * 4
      // takes
      doc.setFontSize(8.3); doc.setFont('helvetica', 'normal')
      if (s.takes.length) {
        let x = M + 2.5; doc.text('Takes:', x, y + 1.2); x += doc.getTextWidth('Takes:') + 2
        for (const t of s.takes) {
          const n = (t.take || '-') + ' '; doc.setTextColor(0); doc.setFont('helvetica', 'normal'); doc.text(n, x, y + 1.2); x += doc.getTextWidth(n)
          const mark = t.ok ? 'OK' : t.ng ? 'NG' : ''
          if (mark) { doc.setFont('helvetica', 'bold'); doc.setTextColor(...(t.ok ? ([26, 127, 55] as [number, number, number]) : ([180, 35, 24] as [number, number, number]))); doc.text(mark, x, y + 1.2); x += doc.getTextWidth(mark) }
          x += 3
          if (x > R - 30) break
        }
        doc.setTextColor(0)
        if (s.ok_take) { doc.setFont('helvetica', 'bold'); doc.text(`OK take ${s.ok_take}`, Math.min(x + 2, R - 22), y + 1.2) }
      } else {
        doc.text(s.outcome === 'done' ? (s.ok_take ? `OK take ${s.ok_take}` : 'No takes noted.') : s.outcome === 'dropped' ? 'No takes.' : 'Not shot.', M + 2.5, y + 1.2)
      }
      y += 5
      if (meta) { doc.setFont('helvetica', 'normal'); doc.setFontSize(7.4); doc.setTextColor(95); doc.text(fit(meta, U - 5)[0], M + 2.5, y + 0.5); doc.setTextColor(0); y += 4 }
      // the comment
      doc.setFont('helvetica', 'normal'); doc.setFontSize(8.4)
      const cl = comment.length ? comment : ['']
      doc.setDrawColor(190); doc.setLineWidth(0.8); doc.line(M + 3.2, y - 0.5, M + 3.2, y + cl.length * 3.9 - 1); doc.setDrawColor(0)
      if (comment.length) doc.text(comment, M + 6, y + 2.5)
      y += cl.length * 3.9 + 3
      doc.setDrawColor(153); doc.setLineWidth(0.25); doc.rect(M, top, U, y - top); doc.setDrawColor(0)
    }
    y += 4
  }

  // ---- footers
  const pages = doc.getNumberOfPages()
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p); doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(90); doc.setDrawColor(153); doc.setLineWidth(0.2)
    doc.line(M, H - 10, R, H - 10); doc.text(`${i.project}, progress report`, M, H - 6); doc.text(`Page ${p} of ${pages}`, R, H - 6, { align: 'right' }); doc.setTextColor(0); doc.setDrawColor(0)
  }
  return doc.output('blob')
}

/** One line of camera facts for a shot: camera, roll, lens, timecodes, sound roll (from its takes). */
function metaLine(s: ProgressShot): string {
  if (!s.takes.length) return ''
  const u = (f: (t: ProgressShot['takes'][number]) => string) => [...new Set(s.takes.map(f).filter(Boolean))].join(', ')
  const cam = u((t) => (t.camera ? `Camera ${t.camera}` : '')), roll = u((t) => (t.roll ? `Roll ${t.roll}` : '')), lens = u((t) => t.lens), t = u((t) => t.t_stop)
  const tc = s.takes[0].tc_in && s.takes[s.takes.length - 1].tc_out ? `TC ${s.takes[0].tc_in} to ${s.takes[s.takes.length - 1].tc_out}` : ''
  const snd = u((t) => (t.sound_roll ? `Sound roll ${t.sound_roll}` : ''))
  return [cam, roll, lens, t, tc, snd].filter(Boolean).join(' · ')
}
void takeLine
