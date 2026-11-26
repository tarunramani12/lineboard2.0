import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useOutletContext, useParams } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { navState, type Ctx } from '../components/ProjectLayout'
import { Dialog, EmptyState, SwipeRow, rowOpen, Icon } from '../components/ui'
import { PageHeader } from '../components/PageHeader'
import { GearChecklist } from '../components/GearChecklist'
import { RowsEditor, type ColDef } from '../components/RowsEditor'
import { useReportDownload } from '../components/ReportButton'
import { CAMERA_LETTERS, RESULT_LABEL, TEST_TYPES, nextTakeFor, takeShotKey, useCameraReports, useCameraTests, type CameraReport, type CameraTest, type Take, type TestClip } from '../lib/camera'
import { canEditDept } from '../lib/deptGear'
import { canDownload } from '../lib/downloads'
import { isOwnerOrAdmin, useScenes } from '../lib/project'
import { shotLabel, useShots } from '../lib/shots'
import { dayShotLabels, useDayShots } from '../lib/dayShots'
import { useProgressReports } from '../lib/progress'
import { sceneChoices } from '../lib/props'
import { buildReportBundle, fileSafe, type Report } from '../lib/reportPdf'
import { SECTIONS } from '../lib/sections'
import { newId, saveError, syncRows, type RowData } from '../lib/rowsSync'
import { supabase } from '../lib/supabase'

const SUBS = [['gear', 'Gear checklist'], ['report', 'Camera report'], ['test', 'Camera test']] as const
type Sub = (typeof SUBS)[number][0]
const fmt = (d: string | null) => (d ? new Date(d + 'T00:00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '')
const dash = <span className="lb-muted lb-dash">–</span>

export default function CameraPage() {
  const { b, pid } = useOutletContext<Ctx>()
  const { sub: raw } = useParams()
  const nav = useNavigate()
  const sub: Sub = SUBS.some(([k]) => k === raw) ? (raw as Sub) : 'gear'
  const st = navState(b, SECTIONS.find((s) => s.path === 'camera')!)
  const tabs = (
    <div className="lb-seg lb-seg--scroll" role="group" aria-label="Camera pages">
      {SUBS.map(([k, l]) => <button key={k} type="button" aria-pressed={sub === k} aria-current={sub === k ? 'true' : undefined} onClick={() => nav(`/p/${pid}/camera/${k}`)}>{l}</button>)}
    </div>
  )
  if (st.locked) {
    return (
      <>
        <PageHeader title="Camera" />
        <EmptyState title="Camera is not open to your team" action={isOwnerOrAdmin(b) ? <Link className="lb-btn" to="../team">Open Team and access</Link> : undefined}>The admin can change this in Team and access.</EmptyState>
      </>
    )
  }
  return sub === 'gear' ? <GearChecklist section="camera" tabs={tabs} /> : sub === 'report' ? <ReportTab tabs={tabs} /> : <TestTab tabs={tabs} />
}

// ---------------------------------------------------------------------------------------------------- camera report
const TAKE_FIELDS = ['scene_id', 'shot_id', 'slate', 'take', 'lens', 't_stop', 'filter', 'nd', 'iso', 'shutter', 'white_balance', 'tc_in', 'tc_out', 'focus_distance', 'sound_roll', 'circled', 'no_good', 'notes']
const TAKE_COLS: ColDef[] = [
  { key: 'scene_id', label: 'Scene', kind: 'scene', w: 150 }, { key: 'shot_id', label: 'Shot', kind: 'shot', w: 70 }, { key: 'slate', label: 'Slate', w: 70, max: 20 }, { key: 'take', label: 'Take', w: 60, max: 20 },
  { key: 'lens', label: 'Lens (mm)', w: 90, max: 40 }, { key: 't_stop', label: 'T-stop', w: 70, max: 20 }, { key: 'filter', label: 'Filter', w: 90, max: 60 }, { key: 'nd', label: 'ND', w: 60, max: 20 },
  { key: 'iso', label: 'ISO / EI', w: 80, max: 20 }, { key: 'shutter', label: 'Shutter', w: 80, max: 20 }, { key: 'white_balance', label: 'WB (K)', w: 80, max: 20 },
  { key: 'tc_in', label: 'TC in', w: 100, max: 20 }, { key: 'tc_out', label: 'TC out', w: 100, max: 20 }, { key: 'focus_distance', label: 'Focus dist.', w: 90, max: 40 },
  { key: 'sound_roll', label: 'Sound roll', w: 90, max: 40 }, { key: 'circled', label: 'OK', kind: 'check', w: 60 }, { key: 'no_good', label: 'NG', kind: 'check', w: 60 }, { key: 'notes', label: 'Notes', w: 200, max: 500 },
]
const blankTake = (): Omit<RowData, 'id'> => ({ scene_id: '', shot_id: '', slate: '', take: '', lens: '', t_stop: '', filter: '', nd: '', iso: '', shutter: '', white_balance: '', tc_in: '', tc_out: '', focus_distance: '', sound_roll: '', circled: false, no_good: false, notes: '' })
/** The Shot column holds a key: a shot id, 'd:' and a pickup or extra shot id, or 'l:' and the number of a shot that was deleted (the number stays in the log as text). */
const toRow = (t: Take): RowData => ({
  id: t.id, ...Object.fromEntries(TAKE_FIELDS.map((k) => [k, (t as unknown as Record<string, string | boolean | null>)[k] ?? ''])),
  shot_id: takeShotKey(t) || (t.shot_label ? 'l:' + t.shot_label : ''),
}) as RowData

function reportPdf(project: string, r: CameraReport, takes: Take[], scenes: { id: string; label: string }[], shotName: (id: string | null) => string = () => ''): Report {
  const facts = [`Camera ${r.camera || '-'}`, r.roll && `Roll ${r.roll}`, r.body, r.codec, r.frame_rate && `${r.frame_rate} fps`, r.shutter && `Shutter ${r.shutter}`, r.iso && `ISO ${r.iso}`, r.white_balance && `WB ${r.white_balance} K`, r.look_lut && `LUT ${r.look_lut}`].filter(Boolean).join('   ')
  const crew = [r.report_date && fmt(r.report_date)].filter(Boolean).join('   ')
  const cols = [['Scene', 14], ['Slate', 6], ['Take', 5], ['Lens', 7], ['T-stop', 6], ['Filter', 8], ['ND', 5], ['ISO', 6], ['Shutter', 7], ['WB', 6], ['TC in', 9], ['TC out', 9], ['Focus', 7], ['Snd', 6], ['OK', 4], ['NG', 4], ['Notes', 16]] as const
  const sceneLabel = (id: string | null) => scenes.find((s) => s.id === id)?.label.split('  ')[0] ?? ''
  return {
    title: 'Camera report', subtitle: [facts, crew, r.notes].filter(Boolean).join('\n'), meta: project, size: 'a4', landscape: true, footer: `${project}, camera report ${r.roll}`,
    blocks: [{ cols: cols.map(([label, w]) => ({ label, w })), empty: 'No takes yet.', rows: takes.map((t) => [sceneLabel(t.scene_id), t.slate, t.take, t.lens, t.t_stop, t.filter, t.nd, t.iso, t.shutter, t.white_balance, t.tc_in, t.tc_out, t.focus_distance, t.sound_roll, t.circled ? 'X' : '', t.no_good ? 'X' : '', t.notes]) }],
    // the roll's facts come first on every row, so the sheet reads as one table
    csv: {
      head: ['Roll', 'Camera', 'Date', 'Camera body', 'Codec', 'Frame rate', 'Look or LUT', 'Scene', 'Shot', 'Slate', 'Take', 'Lens', 'T-stop', 'Filter', 'ND', 'ISO', 'Shutter', 'White balance', 'Timecode in', 'Timecode out', 'Focus distance', 'Sound roll', 'OK', 'No good', 'Notes'],
      rows: takes.map((t) => [r.roll, r.camera, r.report_date ?? '', r.body, r.codec, r.frame_rate, r.look_lut, sceneLabel(t.scene_id), shotName(t.shot_id), t.slate, t.take, t.lens, t.t_stop, t.filter, t.nd, t.iso, t.shutter, t.white_balance, t.tc_in, t.tc_out, t.focus_distance, t.sound_roll, t.circled ? 'Yes' : '', t.no_good ? 'Yes' : '', t.notes]),
    },
  }
}

/** The number at the end of a text, one higher, with the same width ("A001" becomes "A002", "9" becomes "10"). Text without a number gets "1". */
export function nextNumber(text: string): string {
  const m = /(\d+)\s*$/.exec(text)
  if (!m) return text.trim() ? `${text.trim()} 2` : '1'
  const n = String(Number(m[1]) + 1)
  return text.slice(0, m.index) + n.padStart(m[1].length, '0')
}
const ROLL_KEY = 'lineboard.camera.roll.'
const today = () => new Date().toISOString().slice(0, 10)
/** What a continued scene keeps from the take above it. */
const CONTINUE_KEYS = ['scene_id', 'slate', 'lens', 't_stop', 'filter', 'nd', 'iso', 'shutter', 'white_balance', 'focus_distance', 'sound_roll']
const ROLL_FIELDS = ['report_date', 'camera', 'roll', 'body', 'codec', 'frame_rate', 'shutter', 'iso', 'white_balance', 'look_lut', 'notes'] as const

/** One roll: its facts on top and ONE table of takes underneath. Everything saves by itself a moment after you type. */
function RollView({ pid, report, takes, allTakes, reports, sceneOptions, canEdit, onPick, onNewRoll, onDeleted, tabs }: {
  pid: string; report: CameraReport; takes: Take[]; allTakes: Take[]; reports: CameraReport[]; sceneOptions: { id: string; label: string }[]; canEdit: boolean
  onPick: (id: string) => void; onNewRoll: () => void; onDeleted: () => void; tabs: React.ReactNode
}) {
  const { b } = useOutletContext<Ctx>()
  const qc = useQueryClient()
  const [f, setF] = useState(() => Object.fromEntries(ROLL_FIELDS.map((k) => [k, (report as unknown as Record<string, string | null>)[k] ?? ''])) as Record<(typeof ROLL_FIELDS)[number], string>)
  const [rows, setRows] = useState<RowData[]>(() => takes.map(toRow))
  const [asking, setAsking] = useState(false)
  const [state, setState] = useState<'saved' | 'saving' | 'error'>('saved')
  const [error, setError] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  // the shots of the take's scene, numbered like in the Shots section, so a take can say which shot it belongs to
  const shotsQ = useShots(pid)
  const scenesAll = useScenes(pid).data
  // pickups and extra shots are a live list too (refreshed every few seconds), so a pickup added on the call sheet shows up here
  const dayShotsQ = useDayShots(pid)
  const progQ = useProgressReports(pid, true)
  const dayLabels = useMemo(() => dayShotLabels(dayShotsQ.data ?? [], shotsQ.data ?? [], scenesAll ?? []), [dayShotsQ.data, shotsQ.data, scenesAll])
  const wrappedDays = useMemo(() => new Set((progQ.data?.reports ?? []).map((r) => r.day_id)), [progQ.data])
  const shotOptionsOf = (row: RowData) => {
    const sc = (scenesAll ?? []).find((x) => x.id === row.scene_id)
    if (!sc) return []
    const si = (scenesAll ?? []).filter((x) => x.status === 'active').findIndex((x) => x.id === sc.id)
    const key = String(row.shot_id ?? '')
    const list = (shotsQ.data ?? []).filter((x) => x.scene_id === sc.id).map((x, n) => ({ id: x.id, label: shotLabel(sc, si, n + 1) }))
    const extra = (dayShotsQ.data ?? []).filter((d) => d.scene_id === sc.id && (!wrappedDays.has(d.day_id) || key === 'd:' + d.id)).map((d) => ({ id: 'd:' + d.id, label: dayLabels.get(d.id) ?? d.label }))
    const kept = key.startsWith('l:') ? [{ id: key, label: key.slice(2) + ' (deleted)' }] : []
    return [...list, ...extra, ...kept]
  }
  // the shot of a take by key, numbered like in the Shots section (for the spreadsheet)
  const shotNameOf = (key: string | null) => {
    if (!key) return ''
    if (key.startsWith('l:')) return key.slice(2)
    if (key.startsWith('d:')) return dayLabels.get(key.slice(2)) ?? ''
    const sh = (shotsQ.data ?? []).find((x) => x.id === key)
    const sc = (scenesAll ?? []).find((x) => x.id === sh?.scene_id)
    if (!sh || !sc) return ''
    const si = (scenesAll ?? []).filter((x) => x.status === 'active').findIndex((x) => x.id === sc.id)
    return shotLabel(sc, si, (shotsQ.data ?? []).filter((x) => x.scene_id === sc.id).findIndex((x) => x.id === key) + 1)
  }
  // the take number put in by picking a shot, per row: a number someone typed by hand is never overwritten
  const autoTake = useRef(new Map<string, string>())
  const rowsRef = useRef(rows), fRef = useRef(f)
  const dirty = useRef(new Set<string>()), gone = useRef(new Set<string>()), headDirty = useRef(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const refresh = () => { void qc.invalidateQueries({ queryKey: ['camera-reports', pid] }) }

  const flush = async () => {
    clearTimeout(timer.current)
    const ids = [...dirty.current], del = [...gone.current], head = headDirty.current
    if (!ids.length && !del.length && !head) return
    dirty.current.clear(); gone.current.clear(); headDirty.current = false
    setState('saving')
    try {
      if (head) {
        const v = fRef.current
        const { error: e } = await supabase.from('camera_reports').update({ ...v, report_date: v.report_date || null }).eq('id', report.id)
        if (e) throw e
      }
      if (del.length) { const { error: e } = await supabase.from('camera_report_takes').delete().in('id', del); if (e) throw e }
      const body = rowsRef.current.map((r, position) => ({ r, position })).filter(({ r }) => ids.includes(r.id))
        .map(({ r, position }) => {
          const key = String(r.shot_id ?? '')
          const ref = key.startsWith('d:') ? { shot_id: null, day_shot_id: key.slice(2), shot_label: shotNameOf(key) } : key.startsWith('l:') ? { shot_id: null, day_shot_id: null, shot_label: key.slice(2) } : key ? { shot_id: key, day_shot_id: null, shot_label: shotNameOf(key) } : { shot_id: null, day_shot_id: null, shot_label: '' }
          return { id: r.id, report_id: report.id, project_id: pid, position, ...Object.fromEntries(TAKE_FIELDS.map((k) => [k, k === 'scene_id' && !r[k] ? null : r[k]])), ...ref }
        })
      if (body.length) { const { error: e } = await supabase.from('camera_report_takes').upsert(body); if (e) throw e }
      setState('saved'); setError(null); refresh()
    } catch (e) {
      ids.forEach((i) => dirty.current.add(i)); del.forEach((i) => gone.current.add(i)); if (head) headDirty.current = true
      setState('error'); setError(saveError(e))
    }
  }
  const flushRef = useRef(flush); flushRef.current = flush
  const later = () => { clearTimeout(timer.current); timer.current = setTimeout(() => void flushRef.current(), 700); setState('saving') }
  // anything not saved yet is saved when the page is left
  useEffect(() => () => { void flushRef.current() }, [])

  const setHead = (k: (typeof ROLL_FIELDS)[number], v: string) => { const n = { ...fRef.current, [k]: v }; fRef.current = n; setF(n); headDirty.current = true; later() }
  /** The take number for a shot just picked on a row: 1, or one more than the shot's last take in any roll. */
  const takeAfterPick = (rowId: string, key: string, rowsNow: RowData[]) => {
    const others = [...allTakes.filter((t) => t.report_id !== report.id).map((t) => ({ k: takeShotKey(t), take: t.take })), ...rowsNow.filter((r) => r.id !== rowId).map((r) => ({ k: String(r.shot_id ?? ''), take: String(r.take ?? '') }))]
    return nextTakeFor(others.filter((o) => o.k === key).map((o) => o.take))
  }
  const change = (next0: RowData[]) => {
    const prev = rowsRef.current
    const before = new Map(prev.map((r) => [r.id, r]))
    const next = next0.map((r) => {
      const old = before.get(r.id)
      if (!old || String(old.shot_id ?? '') === String(r.shot_id ?? '')) return r
      const key = String(r.shot_id ?? '')
      if (!key || key.startsWith('l:')) return r
      const cur = String(r.take ?? '').trim()
      if (cur && cur !== autoTake.current.get(r.id)) return r
      const t = takeAfterPick(r.id, key, next0)
      autoTake.current.set(r.id, t)
      return { ...r, take: t }
    })
    const prevIdx = new Map(prev.map((r, i) => [r.id, i])), prevRow = new Map(prev.map((r) => [r.id, r]))
    next.forEach((r, i) => { if (prevRow.get(r.id) !== r || prevIdx.get(r.id) !== i) dirty.current.add(r.id) })   // a changed row, or one that moved down
    prev.forEach((r) => { if (!next.some((n) => n.id === r.id)) { gone.current.add(r.id); dirty.current.delete(r.id) } })
    rowsRef.current = next; setRows(next); later()
  }
  /** Continue shot: the same shot, the next take. New shot: the same scene, the shot is chosen next. New scene: an empty row. The very first row starts at take 1. */
  const addRow = (mode: 'shot' | 'new-shot' | 'scene') => {
    const last = rows[rows.length - 1]
    const row: RowData = { id: newId(), ...blankTake() }
    if (!last) { row.take = '1'; autoTake.current.set(row.id, '1') }
    else if (mode === 'shot') { for (const k of CONTINUE_KEYS) row[k] = last[k]; row.shot_id = last.shot_id; row.take = nextNumber(String(last.take ?? '')) }
    else if (mode === 'new-shot') row.scene_id = last.scene_id
    change([...rows, row]); setAsking(false)
  }
  const plus = () => (rows.length === 0 ? addRow('scene') : setAsking((a) => !a))

  const pdf = useReportDownload(`${fileSafe(b.project.name)}-camera-report-${fileSafe(f.roll || 'roll')}`,
    () => buildReportBundle(reportPdf(b.project.name, { ...report, ...f, report_date: f.report_date || null }, rows as unknown as Take[], sceneOptions, shotNameOf)))
  async function deleteRoll() {
    const { data, error: e } = await supabase.from('camera_reports').delete().eq('id', report.id).select('id')
    if (e) { setError(saveError(e)); return }
    if (!data?.length) { setError('You do not have permission to do that.'); return }
    dirty.current.clear(); gone.current.clear(); headDirty.current = false; clearTimeout(timer.current)
    refresh(); onDeleted()
  }
  const head = (id: string, text: string, k: (typeof ROLL_FIELDS)[number], o: { type?: string; max?: number } = {}) => (
    <div className="lb-field"><label htmlFor={id}>{text}</label><input id={id} type={o.type} className="lb-input" value={f[k]} maxLength={o.max ?? 80} disabled={!canEdit} onChange={(e) => setHead(k, e.target.value)} /></div>
  )
  return (
    <>
      <PageHeader title="Camera" info={<><span>Roll <b>{f.roll || '–'}</b>, camera <b>{f.camera || '–'}</b></span><span><b>{rows.length}</b> {rows.length === 1 ? 'take' : 'takes'}, <b>{rows.filter((r) => r.circled).length}</b> OK</span><span>{state === 'saving' ? 'Saving' : state === 'error' ? 'Not saved' : 'Saved'}</span></>}
        menu={[
          { label: 'New roll', icon: 'plus', hidden: !canEdit, onClick: () => { void flush().then(onNewRoll) } },
          { label: 'Download roll', icon: 'download', hidden: !canDownload(b, 'camera'), onClick: () => void pdf.go() },
          { label: 'Delete this roll', icon: 'trash', hidden: !canEdit, onClick: () => setConfirmDelete(true) },
        ]}
        quick={<>{tabs}<select className="lb-input" style={{ width: 'auto', maxWidth: '100%' }} aria-label="Roll" value={report.id} onChange={(e) => { void flush().then(() => onPick(e.target.value)) }}>
          {reports.map((r) => <option key={r.id} value={r.id}>{`Roll ${r.roll || '(no number)'} · camera ${r.camera || '-'}${r.report_date ? ' · ' + fmt(r.report_date) : ''}`}</option>)}
        </select></>} />
      {(error || pdf.error) && <p className="lb-error" role="alert">{error || pdf.error}</p>}
      {confirmDelete && (
        <div className="lb-banner" role="alert"><span>Delete roll {f.roll || '(no number)'} and its {rows.length} takes? This cannot be undone.</span>
          <span className="lb-row"><button className="lb-btn lb-btn--sm" onClick={() => setConfirmDelete(false)}>Keep it</button><button className="lb-btn lb-btn--sm lb-btn--danger" onClick={() => void deleteRoll()}>Delete the roll</button></span></div>
      )}
      <div className="lb-camsheet">
      <div className="lb-camtitle"><b>Camera report</b><span>{b.project.name}</span></div>
      <section aria-label="Roll details">
        <div className="lb-camhead">
          {head('cr-roll', 'Card / roll no.', 'roll', { max: 60 })}
          <div className="lb-field"><label htmlFor="cr-cam">Camera</label>
            <select id="cr-cam" className="lb-input" value={f.camera} disabled={!canEdit} onChange={(e) => setHead('camera', e.target.value)}>{CAMERA_LETTERS.map((c) => <option key={c} value={c}>{c}</option>)}</select></div>
          {head('cr-date', 'Date', 'report_date', { type: 'date' })}
          {head('cr-body', 'Camera body', 'body')}
          {head('cr-codec', 'Codec / format', 'codec')}
          {head('cr-fps', 'Frame rate (fps)', 'frame_rate', { max: 20 })}
          {head('cr-shut', 'Shutter', 'shutter', { max: 20 })}
          {head('cr-iso', 'ISO / EI', 'iso', { max: 20 })}
          {head('cr-wb', 'White balance (K)', 'white_balance', { max: 20 })}
          {head('cr-lut', 'Look / LUT', 'look_lut')}
        </div>
      </section>
      <RowsEditor label="Takes" cols={TAKE_COLS} rows={rows} onChange={change} blank={blankTake} disabled={!canEdit} sceneOptions={sceneOptions} shotOptions={shotOptionsOf} addLabel="+ Add take" noCopy sheet onAdd={plus}
        extra={asking ? (
          <span className="lb-row" role="group" aria-label="Add a take">
            <span className="lb-caption">New take:</span>
            <button type="button" className="lb-btn lb-btn--sm lb-btn--primary" autoFocus onClick={() => addRow('shot')}>Continue shot</button>
            <button type="button" className="lb-btn lb-btn--sm" onClick={() => addRow('new-shot')}>New shot</button>
            <button type="button" className="lb-btn lb-btn--sm" onClick={() => addRow('scene')}>New scene</button>
            <button type="button" className="lb-btn lb-btn--sm" onClick={() => setAsking(false)}>Cancel</button>
          </span>
        ) : null} />
      <div className="lb-field"><label htmlFor="cr-notes">Notes</label><textarea id="cr-notes" className="lb-input lb-textarea" rows={2} maxLength={2000} value={f.notes} disabled={!canEdit} onChange={(e) => setHead('notes', e.target.value)} /></div>
      </div>
      <p className="lb-caption">Last edited {new Date(report.updated_at).toLocaleString()}.</p>
    </>
  )
}

function ReportTab({ tabs }: { tabs: React.ReactNode }) {
  const { b, pid } = useOutletContext<Ctx>()
  const qc = useQueryClient()
  const q = useCameraReports(pid)
  const scenesQ = useScenes(pid)
  const sceneOptions = useMemo(() => sceneChoices((scenesQ.data ?? []).filter((s) => s.status === 'active')), [scenesQ.data])
  const canEdit = canEditDept(b, 'camera')
  const reports = q.data?.reports ?? []
  const takes = q.data?.takes ?? new Map<string, Take[]>()
  const [chosen, setChosen] = useState<string>(() => { try { return localStorage.getItem(ROLL_KEY + pid) ?? '' } catch { return '' } })
  const [error, setError] = useState<string | null>(null)
  const current = reports.find((r) => r.id === chosen) ?? reports[0] ?? null
  const pick = (id: string) => { setChosen(id); try { localStorage.setItem(ROLL_KEY + pid, id) } catch { /* private window */ } }

  // a new roll starts from the one you are on: same camera, crew and settings, the next roll number, today
  async function newRoll() {
    setError(null)
    const base = current
    const body = base
      ? { camera: base.camera, body: base.body, codec: base.codec, frame_rate: base.frame_rate, shutter: base.shutter, iso: base.iso, white_balance: base.white_balance, look_lut: base.look_lut, roll: nextNumber(base.roll) }
      : {}
    const { data, error: e } = await supabase.from('camera_reports').insert({ project_id: pid, report_date: today(), ...body }).select('id').single()
    if (e) { setError(saveError(e)); return }
    await qc.invalidateQueries({ queryKey: ['camera-reports', pid] })
    pick(data.id as string)
  }

  if (q.isLoading) return <><PageHeader title="Camera" quick={tabs} /><p className="lb-caption" role="status">Loading</p></>
  if (!current) {
    return (
      <>
        <PageHeader title="Camera" quick={tabs} />
        {error && <p className="lb-error" role="alert">{error}</p>}
        <EmptyState title="No camera report yet" action={canEdit ? <button className="lb-btn lb-btn--primary" onClick={() => void newRoll()}>Start the first roll</button> : undefined}>
          {canEdit ? 'One report per card or roll. Add its takes in one table.' : 'The Camera department logs its takes here.'}
        </EmptyState>
      </>
    )
  }
  return (
    <>
      {error && <p className="lb-error" role="alert">{error}</p>}
      <RollView key={current.id} pid={pid} report={current} takes={takes.get(current.id) ?? []} allTakes={[...takes.values()].flat()} reports={reports} sceneOptions={sceneOptions} canEdit={canEdit}
        onPick={pick} onNewRoll={() => void newRoll()} onDeleted={() => setChosen('')} tabs={tabs} />
    </>
  )
}

// ---------------------------------------------------------------------------------------------------- camera test
const CLIP_FIELDS = ['clip', 'lens', 't_stop', 'nd', 'subject', 'result', 'notes']
const CLIP_COLS: ColDef[] = [
  { key: 'clip', label: 'Clip', w: 80, max: 60 }, { key: 'lens', label: 'Lens (mm)', w: 90, max: 40 }, { key: 't_stop', label: 'T-stop', w: 70, max: 20 }, { key: 'nd', label: 'ND', w: 60, max: 20 },
  { key: 'subject', label: 'Subject / chart', w: 200, max: 200 }, { key: 'result', label: 'Result', kind: 'pass', w: 110 }, { key: 'notes', label: 'Notes', w: 200, max: 500 },
]
const blankClip = (): Omit<RowData, 'id'> => ({ clip: '', lens: '', t_stop: '', nd: '', subject: '', result: '', notes: '' })

function testPdf(project: string, t: CameraTest, clips: TestClip[]): Report {
  const facts = [t.camera && `Camera ${t.camera}`, t.body, t.test_date && fmt(t.test_date), t.venue && `Venue: ${t.venue}`, t.tested_by && `Tested by: ${t.tested_by}`].filter(Boolean).join('   ')
  const set = [t.iso && `ISO ${t.iso}`, t.white_balance && `WB ${t.white_balance} K`, t.frame_rate && `${t.frame_rate} fps`, t.shutter && `Shutter ${t.shutter}`, t.codec].filter(Boolean).join('   ')
  return {
    title: 'Camera test', subtitle: [facts, `Tests: ${t.test_types.join(', ') || 'none ticked'}`, set, `Overall: ${RESULT_LABEL[t.result]}`, t.notes].filter(Boolean).join('\n'), meta: project, size: 'a4', footer: `${project}, camera test`,
    blocks: [{ cols: [{ label: 'Clip', w: 8 }, { label: 'Lens', w: 8 }, { label: 'T-stop', w: 7 }, { label: 'ND', w: 6 }, { label: 'Subject / chart', w: 24 }, { label: 'Result', w: 9 }, { label: 'Notes', w: 20 }], empty: 'No clips yet.', rows: clips.map((c) => [c.clip, c.lens, c.t_stop, c.nd, c.subject, RESULT_LABEL[c.result], c.notes]) }],
    csv: {
      head: ['Camera', 'Camera body', 'Test date', 'Venue', 'Tested by', 'Tests', 'Overall result', 'Clip', 'Lens', 'T-stop', 'ND', 'Subject or chart', 'Clip result', 'Notes'],
      rows: clips.map((c) => [t.camera, t.body, t.test_date ?? '', t.venue, t.tested_by, t.test_types.join('; '), RESULT_LABEL[t.result], c.clip, c.lens, c.t_stop, c.nd, c.subject, RESULT_LABEL[c.result], c.notes]),
    },
  }
}

function TestDialog({ pid, test, clips, onClose, onSaved }: { pid: string; test: CameraTest | null; clips: TestClip[]; onClose: () => void; onSaved: () => void }) {
  const { b } = useOutletContext<Ctx>()
  const editable = canEditDept(b, 'camera')
  const [f, setF] = useState({
    camera: test?.camera ?? '', body: test?.body ?? '', test_date: test?.test_date ?? '', venue: test?.venue ?? '', tested_by: test?.tested_by ?? '', iso: test?.iso ?? '', white_balance: test?.white_balance ?? '',
    frame_rate: test?.frame_rate ?? '', shutter: test?.shutter ?? '', codec: test?.codec ?? '', result: (test?.result ?? '') as string, notes: test?.notes ?? '',
  })
  const [types, setTypes] = useState<string[]>(test?.test_types ?? [])
  const [rows, setRows] = useState<RowData[]>(() => clips.map((c) => ({ id: c.id, ...Object.fromEntries(CLIP_FIELDS.map((k) => [k, (c as unknown as Record<string, string>)[k] ?? ''])) }) as RowData))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirm, setConfirm] = useState(false)
  const dis = !editable || busy
  const up = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }))
  const pdf = useReportDownload(`${fileSafe(b.project.name)}-camera-test-${fileSafe(f.camera || 'camera')}`, () => buildReportBundle(testPdf(b.project.name, { ...(test as CameraTest), ...f, test_date: f.test_date || null, test_types: types, result: f.result as CameraTest['result'] }, rows as unknown as TestClip[])))
  const field = (id: string, text: string, k: keyof typeof f, o: { type?: string; max?: number } = {}) => (
    <div className="lb-field"><label htmlFor={id}>{text}</label><input id={id} type={o.type} className="lb-input" value={f[k]} maxLength={o.max ?? 80} disabled={dis} onChange={(e) => up(k, e.target.value)} /></div>
  )
  async function save() {
    setBusy(true); setError(null)
    try {
      const body = { ...f, test_date: f.test_date || null, test_types: types }
      let id = test?.id
      if (test) {
        const { data, error: e } = await supabase.from('camera_tests').update(body).eq('id', test.id).eq('updated_at', test.updated_at).select('id')
        if (e) throw e
        if (!data?.length) throw new Error('Someone saved this test while you were editing it. Close it and open it again.')
      } else {
        const { data, error: e } = await supabase.from('camera_tests').insert({ project_id: pid, ...body }).select('id').single()
        if (e) throw e
        id = data.id as string
      }
      await syncRows('camera_test_clips', 'test_id', id!, pid, clips.map((c) => c.id), rows, CLIP_FIELDS)
      onSaved(); onClose()
    } catch (e) { setError(saveError(e)) } finally { setBusy(false) }
  }
  async function remove() {
    if (!test) return
    setBusy(true); setError(null)
    try {
      const { data, error: e } = await supabase.from('camera_tests').delete().eq('id', test.id).select('id')
      if (e) throw e
      if (!data?.length) throw new Error('You do not have permission to do that.')
      onSaved(); onClose()
    } catch (e) { setError(saveError(e)) } finally { setBusy(false) }
  }
  return (
    <Dialog bare wide title={test ? 'Camera test' : 'New camera test'} onClose={onClose}>
      <h2 className="lb-heading" style={{ margin: 0 }}>{test ? `Test of camera ${test.camera || '(no name)'}` : 'New camera test'}</h2>
      <div className="lb-shotgrid">
        {field('ct-cam', 'Camera', 'camera')}{field('ct-body', 'Camera body', 'body')}{field('ct-date', 'Date', 'test_date', { type: 'date' })}
        {field('ct-venue', 'Venue', 'venue', { max: 120 })}{field('ct-by', 'Tested by', 'tested_by', { max: 120 })}
      </div>
      <div className="lb-field">
        <span className="lb-label">Test type</span>
        <div className="lb-checks" role="group" aria-label="Test type">
          {TEST_TYPES.map((t) => (
            <label key={t} className="lb-check"><input type="checkbox" checked={types.includes(t)} disabled={dis} onChange={(e) => setTypes((x) => (e.target.checked ? [...x, t] : x.filter((y) => y !== t)))} /><span>{t}</span></label>
          ))}
        </div>
      </div>
      <div className="lb-shotgrid">
        {field('ct-iso', 'ISO / EI', 'iso', { max: 20 })}{field('ct-wb', 'White balance (K)', 'white_balance', { max: 20 })}{field('ct-fps', 'Frame rate (fps)', 'frame_rate', { max: 20 })}
        {field('ct-shut', 'Shutter', 'shutter', { max: 20 })}{field('ct-codec', 'Codec', 'codec')}
        <div className="lb-field"><label htmlFor="ct-res">Overall result</label>
          <select id="ct-res" className="lb-input" value={f.result} disabled={dis} onChange={(e) => up('result', e.target.value)}><option value="">Not tested</option><option value="pass">Pass</option><option value="fail">Fail</option></select></div>
      </div>
      <h3 className="lb-heading" style={{ margin: 0, fontSize: 16 }}>Test clips</h3>
      <RowsEditor label="Test clips" cols={CLIP_COLS} rows={rows} onChange={setRows} blank={blankClip} disabled={dis} addLabel="Add clip" copyKeys={['lens', 't_stop', 'nd']} />
      <div className="lb-field"><label htmlFor="ct-notes">Notes</label><textarea id="ct-notes" className="lb-input lb-textarea" rows={2} maxLength={2000} value={f.notes} disabled={dis} onChange={(e) => up('notes', e.target.value)} /></div>
      {test && <p className="lb-caption">Last edited {new Date(test.updated_at).toLocaleString()}.</p>}
      {(error || pdf.error) && <p className="lb-error" role="alert">{error || pdf.error}</p>}
      <div className="lb-actions" style={{ justifyContent: 'space-between' }}>
        <span className="lb-row">
          {test && editable && <button className="lb-btn lb-btn--danger" disabled={busy} onClick={() => (confirm ? void remove() : setConfirm(true))}>{confirm ? 'Really delete this test' : 'Delete'}</button>}
          {canDownload(b, 'camera') && <button className="lb-btn" disabled={busy || pdf.busy} onClick={() => void pdf.go()}><Icon name="download" /> Download</button>}
        </span>
        <span className="lb-row">{editable && <button className="lb-btn lb-btn--primary" disabled={busy} onClick={() => void save()}>{busy ? 'Saving' : test ? 'Save' : 'Add'}</button>}</span>
      </div>
    </Dialog>
  )
}

function TestTab({ tabs }: { tabs: React.ReactNode }) {
  const { b, pid } = useOutletContext<Ctx>()
  const qc = useQueryClient()
  const q = useCameraTests(pid)
  const canEdit = canEditDept(b, 'camera')
  const [open, setOpen] = useState<{ id: string | null } | null>(null)
  const refresh = () => { void qc.invalidateQueries({ queryKey: ['camera-tests', pid] }) }
  const tests = q.data?.tests ?? []
  const clips = q.data?.clips ?? new Map<string, TestClip[]>()
  const openTest = open?.id ? tests.find((t) => t.id === open.id) ?? null : null
  const resultBadge = (r: CameraTest['result']) => <span className={'lb-badge' + (r === 'fail' ? ' lb-badge--conflict' : '')}>{RESULT_LABEL[r]}</span>
  return (
    <>
      <PageHeader title="Camera" info={<><span><b>{tests.length}</b> {tests.length === 1 ? 'test' : 'tests'}</span><span><b>{tests.filter((t) => t.result === 'pass').length}</b> passed</span><span><b>{tests.filter((t) => t.result === 'fail').length}</b> failed</span></>}
        menu={[{ label: 'Add camera test', icon: 'plus', hidden: !canEdit, onClick: () => setOpen({ id: null }) }]} quick={tabs} />
      {q.isLoading ? <p className="lb-caption" role="status">Loading</p> : tests.length === 0 ? (
        <EmptyState title="No camera tests yet">{canEdit ? 'Add one row for each camera you test. Open it to log the test clips.' : 'The Camera department logs its tests here.'}</EmptyState>
      ) : (
        <div className="lb-sheet">
          <div className="lb-thead lb-dgrow lb-cthead"><span>Camera</span><span>Date</span><span>Venue</span><span>Tested by</span><span>Tests</span><span>Result</span><span>Clips</span><span className="lb-cclock" /></div>
          {tests.map((t) => (
            <SwipeRow key={t.id} label={`Test of ${t.camera}`} canDelete={canEdit} confirmText="The test and its clips are removed. This cannot be undone."
              onDelete={async () => { const { data, error: e } = await supabase.from('camera_tests').delete().eq('id', t.id).select('id'); if (e) throw new Error(saveError(e)); if (!data?.length) throw new Error('You do not have permission to do that.'); refresh() }}>
              <div className="lb-dgrow lb-cthead lb-ccitem is-click" {...rowOpen(() => setOpen({ id: t.id }))}>
                <button className="lb-shotdesc" onClick={() => setOpen({ id: t.id })} aria-label={`Open the test of ${t.camera || 'a camera'}`}>{t.camera || t.body || 'No camera name'}</button>
                <span className="lb-shotcell">{fmt(t.test_date) || dash}</span>
                <span className="lb-shotcell">{t.venue || dash}</span>
                <span className="lb-shotcell">{t.tested_by || dash}</span>
                <span className="lb-shotcell">{t.test_types.join(', ') || dash}</span>
                <span className="lb-shotcell">{resultBadge(t.result)}</span>
                <span className="lb-shotcell">{clips.get(t.id)?.length ?? 0}</span>
                <span className="lb-cclock">{!canEdit && <span className="lb-rolock" title="Read only"><Icon name="eye" /><span className="lb-sr">Read only</span></span>}</span>
              </div>
            </SwipeRow>
          ))}
        </div>
      )}
      {open && (open.id === null || openTest) && <TestDialog key={open.id ?? 'new'} pid={pid} test={openTest} clips={openTest ? clips.get(openTest.id) ?? [] : []} onClose={() => setOpen(null)} onSaved={refresh} />}
    </>
  )
}
