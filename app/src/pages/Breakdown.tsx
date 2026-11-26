import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Link, useOutletContext, useSearchParams } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { navState, type Ctx } from '../components/ProjectLayout'
import { EmptyState, SceneChip } from '../components/ui'
import { Mark, SceneFind, useSceneFind } from '../components/SceneFind'
import { PageHeader } from '../components/PageHeader'
import { canDownload } from '../lib/downloads'
import { useReportDownload } from '../components/ReportButton'
import { TEXT_COLUMNS, canEditBreakdown, useBreakdown, type BScene, type TextColumn } from '../lib/breakdown'
import { castNamesForScene, useCastCrew } from '../lib/castcrew'
import { friendlyError } from '../lib/errors'
import { locationNamesForScene, useLocations } from '../lib/locations'
import { isOwnerOrAdmin, useScenes } from '../lib/project'
import { buildReportBundle, fileSafe } from '../lib/reportPdf'
import { breakdownReport } from '../lib/reports'
import { matchScene } from '../lib/sceneSearch'
import { SECTIONS } from '../lib/sections'
import { supabase } from '../lib/supabase'

const errText = (e: unknown) => (e instanceof Error && !('code' in e) ? e.message : friendlyError(e))

/** One text paragraph of the sheet. Direction types in it; everyone else reads it. */
function Cell({ sceneId, column, value, label, editable, onSaved, onError, rows = 1 }: {
  sceneId: string; column: TextColumn; value: string; label: string; editable: boolean; onSaved: () => void; onError: (m: string | null) => void; rows?: number
}) {
  const [text, setText] = useState(value)
  const ref = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => { setText(value) }, [value])
  useLayoutEffect(() => { const t = ref.current; if (t) { t.style.height = 'auto'; t.style.height = (t.scrollHeight + 1) + 'px' } }, [text])
  if (!editable) return <span className="lb-bdtext">{value || <span className="lb-muted">–</span>}</span>
  async function save() {
    if (text === value) return
    onError(null)
    const { data, error } = await supabase.from('breakdown_scenes').update({ [column]: text }).eq('scene_id', sceneId).select('scene_id')
    if (error) { onError(errText(error)); setText(value); return }
    if (!data?.length) { onError('You do not have permission to change the breakdown.'); setText(value); return }
    onSaved()
  }
  return <textarea ref={ref} className="lb-input lb-bdarea" rows={rows} style={{ minHeight: rows > 1 ? `${rows * 1.45 + 1.4}em` : undefined }} maxLength={3000} value={text} aria-label={`${label}, ${sceneId}`} onChange={(e) => setText(e.target.value)} onBlur={() => void save()} />
}


const BIG: TextColumn[] = ['synopsis']
const LAST: TextColumn = 'notes'
const SMALL: TextColumn[] = ['story_date', 'day_night']

/** One scene's breakdown sheet on the whole page, like the A4 sheet: big boxes for Direction to write in. Everyone else reads it. */
function SceneSheet({ scene, position, form, location, cast, editable, onSaved, onError, prev, next, back }: {
  scene: { id: string; display_number: string | null; heading: string }; position: number; form: BScene; location: string; cast: string
  editable: boolean; onSaved: () => void; onError: (m: string | null) => void; prev: (() => void) | null; next: (() => void) | null; back: () => void
}) {
  const col = (k: TextColumn) => TEXT_COLUMNS.find((c) => c.key === k)!
  const field = (k: TextColumn, rows: number) => (
    <div className="lb-field" key={k}>
      <label>{col(k).label}</label>
      {editable
        ? <Cell sceneId={scene.id} column={k} value={form[k] ?? ''} label={col(k).label} editable onSaved={onSaved} onError={onError} rows={rows} />
        : <span className="lb-bdtext">{form[k] || <span className="lb-muted">–</span>}</span>}
    </div>
  )
  const rest = TEXT_COLUMNS.filter((c) => !BIG.includes(c.key) && !SMALL.includes(c.key) && c.key !== LAST).map((c) => c.key)
  return (
    <article className="lb-card lb-stack lb-bdsheet" aria-label={`Breakdown sheet, scene ${scene.display_number ?? position}`}>
      <div className="lb-spread">
        <span className="lb-row"><SceneChip n={scene.display_number} position={position} omitted={false} /><span className="lb-bdhead" style={{ margin: 0 }}>{scene.heading || 'No heading'}</span></span>
        <span className="lb-row">
          <button className="lb-btn lb-btn--sm" disabled={!prev} onClick={() => prev?.()} aria-label="Previous scene">← Previous</button>
          <button className="lb-btn lb-btn--sm" disabled={!next} onClick={() => next?.()} aria-label="Next scene">Next →</button>
        </span>
      </div>
      <div className="lb-shotgrid">
        <div className="lb-field"><label>Location</label><span className="lb-bdtext">{location || <span className="lb-muted">–</span>}</span></div>
        <div className="lb-field"><label>Cast</label><span className="lb-bdtext">{cast || <span className="lb-muted">–</span>}</span></div>
      </div>
      <div className="lb-shotgrid">{SMALL.map((k) => field(k, 2))}</div>
      {BIG.map((k) => field(k, 9))}
      <div className="lb-shotgrid">{rest.map((k) => field(k, 5))}</div>
      {field(LAST, 9)}
      {editable && <p className="lb-caption">What you type saves when you leave the box.</p>}
      <div className="lb-row" style={{ justifyContent: 'flex-end' }}><button className="lb-btn lb-btn--primary" onClick={back}>Done</button></div>
    </article>
  )
}

/** The breakdown: one table, one row per scene. Direction owns it. Scene, location and cast fill in from the other tables. */
export default function Breakdown() {
  const { b, pid } = useOutletContext<Ctx>()
  const qc = useQueryClient()
  const def = SECTIONS.find((s) => s.path === 'breakdown')!
  const st = navState(b, def)
  const scenesQ = useScenes(pid)
  const q = useBreakdown(pid)
  const locQ = useLocations(pid)
  const crewQ = useCastCrew(pid, false)
  const find = useSceneFind()
  const [sp, setSp] = useSearchParams()
  const openId = sp.get('scene')
  const [error, setError] = useState<string | null>(null)
  const editable = canEditBreakdown(b)
  const forms = useMemo(() => q.data?.forms ?? new Map<string, BScene>(), [q.data])
  const scenes = useMemo(() => (scenesQ.data ?? []).filter((s) => s.status === 'active' && forms.has(s.id)), [scenesQ.data, forms])
  const refresh = () => { void qc.invalidateQueries({ queryKey: ['breakdown', pid] }) }
  const locationOf = (id: string) => locationNamesForScene(locQ.data, id)
  const castOf = (id: string) => castNamesForScene(crewQ.data?.rows ?? [], crewQ.data?.scenes ?? new Map(), id)
  const pdf = useReportDownload(fileSafe(b.project.name) + '-breakdown',
    (size) => buildReportBundle(breakdownReport({ project: b.project.name, size, scenes: scenesQ.data ?? [], forms, locationOf, castOf })))
  const shown = scenes.filter((s) => matchScene(find.q, { number: s.display_number ?? (scenesQ.data ?? []).indexOf(s) + 1, heading: s.heading }))

  if (st.locked) {
    return (
      <>
        <PageHeader title="Breakdown" />
        <EmptyState title="The breakdown is not open to your team" action={isOwnerOrAdmin(b) ? <Link className="lb-btn" to="../team">Open Team and access</Link> : undefined}>The admin can change this in Team and access.</EmptyState>
      </>
    )
  }
  return (
    <>
      <PageHeader title="Breakdown"
        info={<span><b>{scenes.length}</b> {scenes.length === 1 ? 'scene' : 'scenes'}{editable ? ', tap a scene to write its sheet' : ', read only'}</span>}
        menu={[{ label: 'Download breakdown', icon: 'download', hidden: scenes.length === 0 || !canDownload(b, 'breakdown'), onClick: () => void pdf.go() }]}
        quick={scenes.length > 0 ? (openId ? <button className="lb-btn" onClick={() => setSp({})}>All scenes</button> : <SceneFind find={find} shown={shown.length} />) : undefined} />
      {pdf.error && <p className="lb-error" role="alert">{pdf.error}</p>}
      {error && <p className="lb-error" role="alert">{error}</p>}
      {scenesQ.isLoading || q.isLoading ? <p className="lb-caption" role="status">Loading</p> : scenes.length === 0 ? (
        <EmptyState title="No breakdown rows yet" action={isOwnerOrAdmin(b) ? <Link className="lb-btn" to="../script">Open the Script</Link> : undefined}>
          {editable ? 'Every scene of the script gets a row here.' : 'You see the rows of the scenes you are in.'}
        </EmptyState>
      ) : openId && forms.has(openId) && scenes.some((x) => x.id === openId) ? (() => {
        const i = scenes.findIndex((x) => x.id === openId), sc = scenes[i], all = scenesQ.data ?? []
        const go = (j: number) => setSp({ scene: scenes[j].id })
        return <SceneSheet scene={sc} position={all.indexOf(sc) + 1} form={forms.get(sc.id)!} location={locationOf(sc.id).join(', ') || forms.get(sc.id)!.location}
          cast={castOf(sc.id).join(', ')} editable={editable} onSaved={refresh} onError={setError}
          prev={i > 0 ? () => go(i - 1) : null} next={i < scenes.length - 1 ? () => go(i + 1) : null} back={() => setSp({})} />
      })() : (
        <div className="lb-box">
          {shown.map((s) => {
            const f = forms.get(s.id)!
            const all = scenesQ.data ?? []
            const loc = locationOf(s.id), cast = castOf(s.id)
            const filled = TEXT_COLUMNS.filter((c) => (f[c.key] ?? '').trim() !== '').length
            return (
              <button key={s.id} id={`scene-${s.id}`} type="button" className="lb-tr lb-bdlist is-click" onClick={() => setSp({ scene: s.id })}
                aria-label={`Open the breakdown sheet of scene ${s.display_number ?? all.indexOf(s) + 1}`}>
                <SceneChip n={s.display_number} position={all.indexOf(s) + 1} omitted={false} />
                <span className="lb-stack" style={{ gap: 2, minWidth: 0, alignItems: 'flex-start' }}>
                  <span className="lb-bdhead" style={{ margin: 0 }}><Mark text={s.heading || 'No heading'} query={find.q} /></span>
                  <span className="lb-caption">{[loc.length ? loc.join(', ') : f.location, cast.length ? cast.join(', ') : ''].filter(Boolean).join(' · ') || 'No location or cast yet'}</span>
                </span>
                <span className="lb-caption lb-bdfill">{filled === 0 ? 'Empty' : `${filled} of ${TEXT_COLUMNS.length} filled`}</span>
              </button>
            )
          })}
          {shown.length === 0 && <p className="lb-caption" role="status" style={{ padding: 16 }}>No scenes match “{find.q}”.</p>}
        </div>
      )}
    </>
  )
}
