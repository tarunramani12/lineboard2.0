import { useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useOutletContext, useParams } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { navState, type Ctx } from '../components/ProjectLayout'
import { EmptyState, Icon, SwipeRow, rowOpen } from '../components/ui'
import { FullPage } from '../components/FullPage'
import { PageHeader } from '../components/PageHeader'
import { GearChecklist } from '../components/GearChecklist'
import { DiagramCanvas } from '../components/DiagramCanvas'
import { RowsEditor, type ColDef } from '../components/RowsEditor'
import { useReportDownload } from '../components/ReportButton'
import { canEditDept } from '../lib/deptGear'
import { canDownload } from '../lib/downloads'
import { FIXTURE_ROLES, SHAPES, STATUS_LABEL, useLighting, type Diagram, type Fixture, type Practical, type Shape } from '../lib/lighting'
import { isOwnerOrAdmin, useScenes } from '../lib/project'
import { sceneChoices } from '../lib/props'
import { buildReportPdf, downloadBlob, fileSafe, type Report } from '../lib/reportPdf'
import { SECTIONS } from '../lib/sections'
import { newId, saveError, syncRows, type RowData } from '../lib/rowsSync'
import { supabase } from '../lib/supabase'

const SUBS = [['gear', 'Gear list'], ['diagrams', 'Lighting diagrams']] as const
type Sub = (typeof SUBS)[number][0]
const dash = <span className="lb-muted lb-dash">–</span>

export default function LightingPage() {
  const { b, pid } = useOutletContext<Ctx>()
  const { sub: raw } = useParams()
  const nav = useNavigate()
  const sub: Sub = SUBS.some(([k]) => k === raw) ? (raw as Sub) : 'gear'
  const st = navState(b, SECTIONS.find((s) => s.path === 'lighting')!)
  const tabs = (
    <div className="lb-seg lb-seg--scroll" role="group" aria-label="Lighting and grip pages">
      {SUBS.map(([k, l]) => <button key={k} type="button" aria-pressed={sub === k} aria-current={sub === k ? 'true' : undefined} onClick={() => nav(`/p/${pid}/lighting/${k}`)}>{l}</button>)}
    </div>
  )
  if (st.locked) {
    return (
      <>
        <PageHeader title="Lighting and grip" />
        <EmptyState title="Lighting and grip is not open to your team" action={isOwnerOrAdmin(b) ? <Link className="lb-btn" to="../team">Open Team and access</Link> : undefined}>The admin can change this in Team and access.</EmptyState>
      </>
    )
  }
  return sub === 'gear' ? <GearChecklist section="lighting" tabs={tabs} /> : <DiagramsTab tabs={tabs} />
}

const FIX_FIELDS = ['no', 'fixture_type', 'role', 'power_w', 'place', 'height', 'distance', 'intensity', 'gel', 'diffusion', 'modifier', 'dimmer_ch']
const FIX_COLS: ColDef[] = [
  { key: 'no', label: 'No.', w: 60, max: 10 }, { key: 'fixture_type', label: 'Fixture type', w: 140, max: 80 }, { key: 'role', label: 'Role', w: 110, max: 40 }, { key: 'power_w', label: 'Power (W)', w: 90, max: 20 },
  { key: 'place', label: 'Position', w: 120, max: 80 }, { key: 'height', label: 'Height', w: 80, max: 30 }, { key: 'distance', label: 'Distance', w: 80, max: 30 }, { key: 'intensity', label: 'Intensity (%)', w: 100, max: 20 },
  { key: 'gel', label: 'Gel / filter', w: 110, max: 60 }, { key: 'diffusion', label: 'Diffusion', w: 110, max: 60 }, { key: 'modifier', label: 'Modifier', w: 110, max: 60 }, { key: 'dimmer_ch', label: 'Dimmer ch.', w: 90, max: 20 },
]
const PRAC_FIELDS = ['practical', 'bulb', 'dimmed', 'notes']
const PRAC_COLS: ColDef[] = [{ key: 'practical', label: 'Practical', w: 160, max: 80 }, { key: 'bulb', label: 'Bulb / output', w: 120, max: 60 }, { key: 'dimmed', label: 'Dimmed (%)', w: 100, max: 20 }, { key: 'notes', label: 'Notes', w: 220, max: 200 }]
const pick = (o: object, keys: string[]) => Object.fromEntries(keys.map((k) => [k, (o as Record<string, string>)[k] ?? ''])) as Record<string, string>
const blankFix = (): Omit<RowData, 'id'> => Object.fromEntries(FIX_FIELDS.map((k) => [k, ''])) as Omit<RowData, 'id'>
const blankPrac = (): Omit<RowData, 'id'> => Object.fromEntries(PRAC_FIELDS.map((k) => [k, ''])) as Omit<RowData, 'id'>

function diagramPdf(project: string, d: Diagram, sceneLabel: string, fixtures: Fixture[], practicals: Practical[]): Report {
  const facts = [sceneLabel && `Scene ${sceneLabel}`, d.set_room && `Set: ${d.set_room}`, d.slate && `Slate ${d.slate}`, d.int_ext && d.int_ext.toUpperCase(), d.day_night && d.day_night.toUpperCase(), d.story_time && `Story time: ${d.story_time}`].filter(Boolean).join('   ')
  const look = [d.colour_temp && `${d.colour_temp} K`, d.key_stop && `Key stop ${d.key_stop}`, d.contrast_ratio && `Contrast ${d.contrast_ratio}`, d.iso && `ISO ${d.iso}`, d.scale && `Scale ${d.scale}`].filter(Boolean).join('   ')
  return {
    title: `Lighting diagram${d.title ? `, ${d.title}` : ''}`, subtitle: [facts, look, d.notes].filter(Boolean).join('\n'), meta: project, size: 'a4', landscape: true, footer: `${project}, lighting diagram`,
    blocks: [
      { heading: 'Fixture key', cols: [['No.', 5], ['Fixture', 14], ['Role', 9], ['W', 6], ['Position', 12], ['Height', 7], ['Distance', 8], ['%', 5], ['Gel', 9], ['Diffusion', 9], ['Modifier', 9], ['Dimmer', 7]].map(([label, w]) => ({ label: label as string, w: w as number })), empty: 'No fixtures listed.',
        rows: fixtures.map((f) => [f.no, f.fixture_type, f.role, f.power_w, f.place, f.height, f.distance, f.intensity, f.gel, f.diffusion, f.modifier, f.dimmer_ch]) },
      { heading: 'Practicals', cols: [{ label: 'Practical', w: 20 }, { label: 'Bulb / output', w: 14 }, { label: 'Dimmed %', w: 8 }, { label: 'Notes', w: 30 }], empty: 'No practicals listed.', rows: practicals.map((p) => [p.practical, p.bulb, p.dimmed, p.notes]) },
    ],
  }
}

/** The drawing as a PNG: the page's colours are replaced with black on white so it prints. */
async function drawingPng(): Promise<Blob> {
  const el = document.querySelector<SVGSVGElement>('.lb-drawsvg')
  if (!el) throw new Error('There is no drawing to download.')
  const clone = el.cloneNode(true) as SVGSVGElement
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg'); clone.setAttribute('width', '2000'); clone.setAttribute('height', '1400')
  const bg = document.createElementNS('http://www.w3.org/2000/svg', 'rect'); bg.setAttribute('width', '1000'); bg.setAttribute('height', '700'); bg.setAttribute('fill', '#fff'); clone.insertBefore(bg, clone.firstChild)
  const style = document.createElementNS('http://www.w3.org/2000/svg', 'style'); style.textContent = 'text{fill:#000;font-family:Arial,Helvetica,sans-serif}'; clone.insertBefore(style, clone.firstChild)
  const xml = new XMLSerializer().serializeToString(clone).replace(/var\(--ink\)/g, '#000').replace(/#2f6bff/g, '#000').replace(/stroke-opacity="\.12"/g, 'stroke-opacity=".15"')
  const url = URL.createObjectURL(new Blob([xml], { type: 'image/svg+xml;charset=utf-8' }))
  try {
    const img = new Image()
    await new Promise<void>((ok, bad) => { img.onload = () => ok(); img.onerror = () => bad(new Error('The drawing could not be turned into a picture.')); img.src = url })
    const c = document.createElement('canvas'); c.width = 2000; c.height = 1400
    c.getContext('2d')!.drawImage(img, 0, 0, 2000, 1400)
    return await new Promise<Blob>((ok, bad) => c.toBlob((bl) => (bl ? ok(bl) : bad(new Error('The picture could not be made.'))), 'image/png'))
  } finally { URL.revokeObjectURL(url) }
}

export function DiagramDialog({ pid, diagram, fixtures, practicals, sceneOptions, defaultScene, onClose, onSaved }: {
  pid: string; diagram: Diagram | null; fixtures: Fixture[]; practicals: Practical[]; sceneOptions: { id: string; label: string }[]; defaultScene: string; onClose: () => void; onSaved: () => void
}) {
  const { b } = useOutletContext<Ctx>()
  const editable = canEditDept(b, 'lighting')
  const [f, setF] = useState({
    scene_id: diagram?.scene_id ?? defaultScene, title: diagram?.title ?? '', set_room: diagram?.set_room ?? '', slate: diagram?.slate ?? '', int_ext: diagram?.int_ext ?? '', day_night: diagram?.day_night ?? '',
    story_time: diagram?.story_time ?? '', colour_temp: diagram?.colour_temp ?? '', key_stop: diagram?.key_stop ?? '', contrast_ratio: diagram?.contrast_ratio ?? '', iso: diagram?.iso ?? '', scale: diagram?.scale ?? '',
    north_deg: String(diagram?.north_deg ?? 0), status: diagram?.status ?? 'draft', notes: diagram?.notes ?? '',
  })
  const [shapes, setShapes] = useState<Shape[]>(diagram?.shapes ?? [])
  const [fix, setFix] = useState<RowData[]>(() => fixtures.map((x) => ({ id: x.id, ...pick(x, FIX_FIELDS) })))
  const [prac, setPrac] = useState<RowData[]>(() => practicals.map((x) => ({ id: x.id, ...pick(x, PRAC_FIELDS) })))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirm, setConfirm] = useState(false)
  const first = useRef<string | null>(null)
  const snapshot = JSON.stringify([f, shapes, fix, prac])
  if (first.current === null) first.current = snapshot
  const dirty = snapshot !== first.current
  const dis = !editable || busy
  const up = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }))
  const sceneLabel = sceneOptions.find((s) => s.id === f.scene_id)?.label.split('  ')[0] ?? ''
  const north = ((Number(f.north_deg) || 0) % 360 + 360) % 360
  const pdf = useReportDownload(`${fileSafe(b.project.name)}-lighting-diagram-${fileSafe(f.title || sceneLabel || 'diagram')}`,
    () => buildReportPdf(diagramPdf(b.project.name, { ...(diagram as Diagram), ...f, north_deg: north, int_ext: f.int_ext as Diagram['int_ext'], day_night: f.day_night as Diagram['day_night'] }, sceneLabel, fix as unknown as Fixture[], prac as unknown as Practical[])))
  const field = (id: string, text: string, k: keyof typeof f, o: { max?: number; hint?: string } = {}) => (
    <div className="lb-field"><label htmlFor={id}>{text}</label><input id={id} className="lb-input" value={f[k]} maxLength={o.max ?? 60} disabled={dis} placeholder={o.hint} onChange={(e) => up(k, e.target.value)} /></div>
  )
  // a numbered light placed on the drawing gets its row in the fixture key
  const onNumbered = (s: Shape) => setFix((rows) => [...rows, { id: newId(), ...blankFix(), no: String(s.n), fixture_type: SHAPES.find((x) => x.t === s.t)?.label ?? '' }])

  async function save(): Promise<boolean> {
    if (!f.scene_id) { setError('Pick the scene this diagram is for.'); return false }
    setBusy(true); setError(null)
    try {
      const body = { ...f, north_deg: north, shapes }
      let id = diagram?.id
      if (diagram) {
        const { data, error: e } = await supabase.from('lighting_diagrams').update(body).eq('id', diagram.id).eq('updated_at', diagram.updated_at).select('id')
        if (e) throw e
        if (!data?.length) throw new Error('Someone saved this diagram while you were editing it. Close it and open it again.')
      } else {
        const { data, error: e } = await supabase.from('lighting_diagrams').insert({ project_id: pid, ...body }).select('id').single()
        if (e) throw e
        id = data.id as string
      }
      await syncRows('lighting_fixtures', 'diagram_id', id!, pid, fixtures.map((x) => x.id), fix, FIX_FIELDS)
      await syncRows('lighting_practicals', 'diagram_id', id!, pid, practicals.map((x) => x.id), prac, PRAC_FIELDS)
      onSaved(); onClose()
      return true
    } catch (e) { setError(saveError(e)); return false } finally { setBusy(false) }
  }
  async function remove() {
    if (!diagram) return
    setBusy(true); setError(null)
    try {
      const { data, error: e } = await supabase.from('lighting_diagrams').delete().eq('id', diagram.id).select('id')
      if (e) throw e
      if (!data?.length) throw new Error('You do not have permission to do that.')
      onSaved(); onClose()
    } catch (e) { setError(saveError(e)) } finally { setBusy(false) }
  }
  async function picture() {
    setError(null)
    try { downloadBlob(await drawingPng(), `${fileSafe(b.project.name)}-lighting-diagram-${fileSafe(f.title || sceneLabel || 'diagram')}.png`) } catch (e) { setError(saveError(e)) }
  }
  return (
    <FullPage label={<><b>Lighting diagram</b> · {diagram ? diagram.title || sceneLabel && `Scene ${sceneLabel}` || 'Untitled' : 'New'}{editable ? '' : ' · read only'}</>}
      dirty={dirty && editable} onDiscard={onClose} onSave={save}
      actions={editable ? <button type="button" className="lb-btn lb-btn--primary" disabled={busy || !dirty} onClick={() => void save()}>{busy ? 'Saving' : diagram ? 'Save' : 'Add'}</button> : undefined}
      notes={error || pdf.error ? <p className="lb-error" role="alert">{error || pdf.error}</p> : undefined}>
      <div className="lb-shotgrid">
        <div className="lb-field"><label htmlFor="ld-scene">Scene</label>
          <select id="ld-scene" className="lb-input" value={f.scene_id} disabled={dis} onChange={(e) => up('scene_id', e.target.value)}>
            <option value="">Pick a scene</option>{sceneOptions.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
          </select></div>
        {field('ld-title', 'Diagram name / setup', 'title', { max: 120, hint: 'for example Setup 2, window wide' })}
        {field('ld-set', 'Set / room', 'set_room', { max: 120 })}
        {field('ld-slate', 'Slate / setup', 'slate', { max: 20 })}
        <div className="lb-field"><label htmlFor="ld-ie">Interior / exterior</label>
          <select id="ld-ie" className="lb-input" value={f.int_ext} disabled={dis} onChange={(e) => up('int_ext', e.target.value)}><option value="">Not set</option><option value="int">Interior</option><option value="ext">Exterior</option></select></div>
        <div className="lb-field"><label htmlFor="ld-dn">Day / night</label>
          <select id="ld-dn" className="lb-input" value={f.day_night} disabled={dis} onChange={(e) => up('day_night', e.target.value)}><option value="">Not set</option><option value="day">Day</option><option value="night">Night</option></select></div>
        {field('ld-time', 'Story time of day', 'story_time', { max: 40 })}
        {field('ld-k', 'Colour temperature (K)', 'colour_temp', { max: 20 })}
        {field('ld-stop', 'Key stop', 'key_stop', { max: 20 })}
        {field('ld-contrast', 'Contrast ratio', 'contrast_ratio', { max: 20 })}
        {field('ld-iso', 'ISO / EI', 'iso', { max: 20 })}
        {field('ld-scale', 'Scale', 'scale', { max: 40, hint: 'for example 1 large square = 1 m' })}
        <div className="lb-field"><label htmlFor="ld-north">North (degrees)</label><input id="ld-north" type="number" min={0} max={359} className="lb-input" value={f.north_deg} disabled={dis} onChange={(e) => up('north_deg', e.target.value)} /></div>
        <div className="lb-field"><label htmlFor="ld-status">Status</label>
          <select id="ld-status" className="lb-input" value={f.status} disabled={dis} onChange={(e) => up('status', e.target.value)}>{(['draft', 'ready', 'shot'] as const).map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}</select></div>
      </div>
      <h3 className="lb-heading" style={{ margin: 0, fontSize: 16 }}>Drawing</h3>
      <DiagramCanvas shapes={shapes} onChange={setShapes} disabled={dis} scale={f.scale} northDeg={north} onNumbered={onNumbered} />
      <h3 className="lb-heading" style={{ margin: 0, fontSize: 16 }}>Fixture key</h3>
      <RowsEditor label="Fixture key" cols={FIX_COLS} rows={fix} onChange={setFix} blank={blankFix} disabled={dis} addLabel="Add fixture" copyKeys={['fixture_type', 'role', 'power_w', 'gel', 'diffusion', 'modifier']} />
      <datalist id="ld-roles">{FIXTURE_ROLES.map((r) => <option key={r} value={r} />)}</datalist>
      <h3 className="lb-heading" style={{ margin: 0, fontSize: 16 }}>Practicals</h3>
      <RowsEditor label="Practicals" cols={PRAC_COLS} rows={prac} onChange={setPrac} blank={blankPrac} disabled={dis} addLabel="Add practical" />
      <div className="lb-field"><label htmlFor="ld-notes">Notes</label><textarea id="ld-notes" className="lb-input lb-textarea" rows={2} maxLength={2000} value={f.notes} disabled={dis} onChange={(e) => up('notes', e.target.value)} /></div>
      {diagram && <p className="lb-caption">Last edited {new Date(diagram.updated_at).toLocaleString()}.</p>}
      <div className="lb-actions" style={{ justifyContent: 'flex-start' }}>
        <span className="lb-row">
          {diagram && editable && <button className="lb-btn lb-btn--danger" disabled={busy} onClick={() => (confirm ? void remove() : setConfirm(true))}>{confirm ? 'Really delete this diagram' : 'Delete'}</button>}
          {canDownload(b, 'lighting') && <><button className="lb-btn" disabled={busy} onClick={() => void picture()}><Icon name="download" /> Picture</button><button className="lb-btn" disabled={busy || pdf.busy} onClick={() => void pdf.go()}><Icon name="download" /> PDF</button></>}
        </span>
      </div>
    </FullPage>
  )
}

function DiagramsTab({ tabs }: { tabs: React.ReactNode }) {
  const { b, pid } = useOutletContext<Ctx>()
  const qc = useQueryClient()
  const q = useLighting(pid)
  const scenesQ = useScenes(pid)
  const sceneOptions = useMemo(() => sceneChoices((scenesQ.data ?? []).filter((s) => s.status === 'active')), [scenesQ.data])
  const canEdit = canEditDept(b, 'lighting')
  const [open, setOpen] = useState<{ id: string | null } | null>(null)
  const [scene, setScene] = useState('')
  const refresh = () => { void qc.invalidateQueries({ queryKey: ['lighting', pid] }) }
  const all = q.data?.diagrams ?? []
  const fixtures = q.data?.fixtures ?? new Map<string, Fixture[]>()
  const practicals = q.data?.practicals ?? new Map<string, Practical[]>()
  const shown = all.filter((d) => !scene || d.scene_id === scene).sort((a, z) => (sceneOptions.findIndex((s) => s.id === a.scene_id) - sceneOptions.findIndex((s) => s.id === z.scene_id)) || a.created_at.localeCompare(z.created_at))
  const openDiagram = open?.id ? all.find((d) => d.id === open.id) ?? null : null
  const label = (id: string) => sceneOptions.find((s) => s.id === id)?.label ?? ''
  return (
    <>
      <PageHeader title="Lighting and grip" info={<><span><b>{all.length}</b> {all.length === 1 ? 'diagram' : 'diagrams'}</span><span><b>{new Set(all.map((d) => d.scene_id)).size}</b> scenes</span></>}
        menu={[{ label: 'Add lighting diagram', icon: 'plus', hidden: !canEdit, onClick: () => setOpen({ id: null }) }]}
        quick={<>{tabs}<select className="lb-input" style={{ width: 'auto', maxWidth: '100%' }} aria-label="Scene" value={scene} onChange={(e) => setScene(e.target.value)}><option value="">All scenes</option>{sceneOptions.filter((s) => all.some((d) => d.scene_id === s.id)).map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select></>} />
      {q.isLoading ? <p className="lb-caption" role="status">Loading</p> : all.length === 0 ? (
        <EmptyState title="No lighting diagrams yet">{canEdit ? 'Add one or more diagrams for each scene: draw the set, place the lights and list them in the fixture key.' : 'The Lighting and grip department draws its diagrams here.'}</EmptyState>
      ) : (
        <div className="lb-sheet">
          <div className="lb-thead lb-dgrow lb-ldhead"><span>Scene</span><span>Diagram</span><span>Set / room</span><span>Slate</span><span>I / E</span><span>D / N</span><span>Status</span><span>Fixtures</span><span className="lb-cclock" /></div>
          {shown.map((d) => (
            <SwipeRow key={d.id} label={d.title || 'Lighting diagram'} canDelete={canEdit} confirmText="The diagram and its fixture key are removed. This cannot be undone."
              onDelete={async () => { const { data, error: e } = await supabase.from('lighting_diagrams').delete().eq('id', d.id).select('id'); if (e) throw new Error(saveError(e)); if (!data?.length) throw new Error('You do not have permission to do that.'); refresh() }}>
              <div className="lb-dgrow lb-ldhead lb-ccitem is-click" {...rowOpen(() => setOpen({ id: d.id }))}>
                <button className="lb-shotdesc" onClick={() => setOpen({ id: d.id })} aria-label={`Open the diagram ${d.title || 'without a name'}`}>{label(d.scene_id).split('  ')[0] || 'Scene'}</button>
                <span className="lb-shotcell">{d.title || dash}</span>
                <span className="lb-shotcell">{d.set_room || dash}</span>
                <span className="lb-shotcell">{d.slate || dash}</span>
                <span className="lb-shotcell">{d.int_ext ? d.int_ext.toUpperCase() : dash}</span>
                <span className="lb-shotcell">{d.day_night ? d.day_night.toUpperCase() : dash}</span>
                <span className="lb-shotcell"><span className="lb-badge">{STATUS_LABEL[d.status]}</span></span>
                <span className="lb-shotcell">{fixtures.get(d.id)?.length ?? 0}</span>
                <span className="lb-cclock">{!canEdit && <span className="lb-rolock" title="Read only"><Icon name="lock" /><span className="lb-sr">Read only</span></span>}</span>
              </div>
            </SwipeRow>
          ))}
          {shown.length === 0 && <p className="lb-caption" style={{ padding: 16 }}>No diagrams for this scene.</p>}
        </div>
      )}
      {open && (open.id === null || openDiagram) && (
        <DiagramDialog key={open.id ?? 'new'} pid={pid} diagram={openDiagram} fixtures={openDiagram ? fixtures.get(openDiagram.id) ?? [] : []} practicals={openDiagram ? practicals.get(openDiagram.id) ?? [] : []}
          sceneOptions={sceneOptions} defaultScene={scene || sceneOptions[0]?.id || ''} onClose={() => setOpen(null)} onSaved={refresh} />
      )}
    </>
  )
}
