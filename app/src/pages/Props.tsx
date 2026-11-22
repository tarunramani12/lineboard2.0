import { useMemo, useState } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { navState, type Ctx } from '../components/ProjectLayout'
import { Dialog, EmptyState, Icon, SwipeRow, rowOpen } from '../components/ui'
import { ScenePicker } from '../components/ScenePicker'
import { PageHeader } from '../components/PageHeader'
import { canDownload } from '../lib/downloads'
import { useReportDownload } from '../components/ReportButton'
import { friendlyError } from '../lib/errors'
import { canEditPropsFor, sceneChoices, scenesText, teamsIEditProps, useProps, type Prop } from '../lib/props'
import { isOwnerOrAdmin, useScenes } from '../lib/project'
import { buildReportPdf, fileSafe } from '../lib/reportPdf'
import { propsReport } from '../lib/reports'
import { SECTIONS } from '../lib/sections'
import { supabase } from '../lib/supabase'

const errText = (e: unknown) => (e instanceof Error && !('code' in e) ? e.message : friendlyError(e))

function PropDialog({ pid, prop, links, sceneOptions, defaultTeam, onClose, onSaved }: {
  pid: string; prop: Prop | null; links: string[]; sceneOptions: { id: string; label: string }[]; defaultTeam: string; onClose: () => void; onSaved: () => void
}) {
  const { b } = useOutletContext<Ctx>()
  const mine = teamsIEditProps(b)
  const editable = prop ? canEditPropsFor(b, prop.team_id) : mine.length > 0
  const [name, setName] = useState(prop?.name ?? '')
  const [qty, setQty] = useState(String(prop?.quantity ?? 1))
  const [description, setDescription] = useState(prop?.description ?? '')
  const [notes, setNotes] = useState(prop?.notes ?? '')
  const [teamId] = useState(prop?.team_id ?? defaultTeam)
  const [picked, setPicked] = useState<Set<string>>(new Set(links))
  const [allScenes, setAllScenes] = useState(prop?.all_scenes ?? false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirm, setConfirm] = useState(false)
  const dis = !editable || busy

  async function save() {
    const q = Number(qty)
    if (!name.trim()) { setError('Enter a name.'); return }
    if (!Number.isInteger(q) || q < 1) { setError('The quantity must be a whole number, at least 1.'); return }
    setBusy(true); setError(null)
    try {
      const body = { name: name.trim(), quantity: q, description: description.trim(), notes, all_scenes: allScenes }
      let id = prop?.id
      if (prop) {
        const patch: Record<string, unknown> = { ...body }
        if (teamId !== prop.team_id) patch.team_id = teamId
        const { data, error: e } = await supabase.from('props').update(patch).eq('id', prop.id).eq('updated_at', prop.updated_at).select('id')
        if (e) throw e
        if (!data?.length) throw new Error('Someone saved this prop while you were editing it. Close it and open it again.')
      } else {
        const { data, error: e } = await supabase.from('props').insert({ project_id: pid, team_id: teamId, ...body }).select('id').single()
        if (e) throw e
        id = data.id as string
      }
      if (id) {
        const before = new Set(links)
        const add = [...picked].filter((s) => !before.has(s)), drop = [...before].filter((s) => !picked.has(s))
        if (drop.length) { const { error: e } = await supabase.from('prop_scenes').delete().eq('prop_id', id).in('scene_id', drop); if (e) throw e }
        if (add.length) { const { error: e } = await supabase.from('prop_scenes').insert(add.map((scene_id) => ({ prop_id: id, scene_id, project_id: pid }))); if (e) throw e }
      }
      onSaved(); onClose()
    } catch (e) { setError(errText(e)) } finally { setBusy(false) }
  }
  async function remove() {
    if (!prop) return
    setBusy(true); setError(null)
    try {
      const { data, error: e } = await supabase.from('props').delete().eq('id', prop.id).select('id')
      if (e) throw e
      if (!data?.length) throw new Error('You do not have permission to do that.')
      onSaved(); onClose()
    } catch (e) { setError(errText(e)) } finally { setBusy(false) }
  }
  const field = (id: string, text: string, node: React.ReactNode, hint?: string) => <div className="lb-field"><label htmlFor={id}>{text}</label>{node}{hint && <span className="lb-caption">{hint}</span>}</div>

  return (
    <Dialog bare wide title={prop ? 'Edit prop' : 'New prop'} onClose={onClose}>
      <h2 className="lb-heading" style={{ margin: 0 }}>{prop ? prop.name : 'Add a prop'}</h2>
      <div className="lb-shotgrid">
        {field('pr-name', 'Name', <input id="pr-name" className="lb-input" autoFocus={!prop} value={name} maxLength={120} disabled={dis} onChange={(e) => setName(e.target.value)} />)}
        {field('pr-qty', 'Quantity', <input id="pr-qty" type="number" min={1} max={9999} className="lb-input" value={qty} disabled={dis} onChange={(e) => setQty(e.target.value)} />, 'At least 1.')}
      </div>
      {field('pr-desc', 'Description', <textarea id="pr-desc" className="lb-input lb-textarea" rows={2} maxLength={500} value={description} disabled={dis} onChange={(e) => setDescription(e.target.value)} />)}
      <ScenePicker options={sceneOptions} picked={picked} allScenes={allScenes} disabled={dis} onChange={(p, all) => { setPicked(p); setAllScenes(all) }}
        allHint="every scene in the script, including scenes added later" emptyText="The script has no scenes yet." />
      {field('pr-notes', 'Notes', <textarea id="pr-notes" className="lb-input lb-textarea" rows={2} maxLength={500} value={notes} disabled={dis} onChange={(e) => setNotes(e.target.value)} />)}
      {prop && <p className="lb-caption">Last edited {new Date(prop.updated_at).toLocaleString()}.</p>}
      {error && <p className="lb-error" role="alert">{error}</p>}
      <div className="lb-actions" style={{ justifyContent: 'space-between' }}>
        <span className="lb-row">{prop && editable && <button className="lb-btn lb-btn--danger" disabled={busy} onClick={() => (confirm ? void remove() : setConfirm(true))}>{confirm ? 'Really delete this prop' : 'Delete'}</button>}</span>
        <span className="lb-row"><button className="lb-btn" onClick={onClose}>Close</button>{editable && <button className="lb-btn lb-btn--primary" disabled={busy} onClick={save}>{busy ? 'Saving' : prop ? 'Save' : 'Add'}</button>}</span>
      </div>
    </Dialog>
  )
}

/** Props belong to the whole film, not to a block. Art owns them; Direction and the owner read them. */
export default function PropsPage() {
  const { b, pid } = useOutletContext<Ctx>()
  const qc = useQueryClient()
  const def = SECTIONS.find((s) => s.path === 'props')!
  const st = navState(b, def)
  const q = useProps(pid)
  const scenesQ = useScenes(pid)
  const mine = teamsIEditProps(b)
  const [open, setOpen] = useState<{ id: string | null } | null>(null)
  const refresh = () => { void qc.invalidateQueries({ queryKey: ['props', pid] }) }
  const props = useMemo(() => q.data?.props ?? [], [q.data])
  const links = q.data?.links ?? new Map<string, string[]>()
  const sceneOptions = useMemo(() => sceneChoices(scenesQ.data ?? []), [scenesQ.data])
  const defaultTeam = (mine.find((t) => t.role_tag === 'art') ?? mine[0])?.id ?? ''
  const pdf = useReportDownload(`${fileSafe(b.project.name)}-props`,
    (size) => buildReportPdf(propsReport({ project: b.project.name, size, props, links, scenes: scenesQ.data ?? [], teams: b.teams })))
  const openProp = open?.id ? props.find((p) => p.id === open.id) ?? null : null
  const total = props.reduce((n, p) => n + p.quantity, 0)

  if (st.locked) {
    return (
      <>
        <PageHeader title="Props" />
        <EmptyState title="Props are not open to your team" action={isOwnerOrAdmin(b) ? <Link className="lb-btn" to="../team">Open Team and access</Link> : undefined}>Props belong to Art. Direction can read them too.</EmptyState>
      </>
    )
  }
  return (
    <>
      <PageHeader title="Props"
        info={<span><b>{props.length}</b> {props.length === 1 ? 'prop' : 'props'}, {total} in all</span>}
        menu={[
          { label: 'Add prop', icon: 'plus', hidden: mine.length === 0, onClick: () => setOpen({ id: null }) },
          { label: 'Download props PDF', icon: 'download', hidden: props.length === 0 || !canDownload(b, 'props'), onClick: () => void pdf.go() },
        ]} />
      {pdf.error && <p className="lb-error" role="alert">{pdf.error}</p>}
      {q.isLoading ? <p className="lb-caption" role="status">Loading</p> : props.length === 0 ? (
        <EmptyState title="No props yet">{mine.length > 0 ? 'Add props one at a time. Tick the scenes each one is used in, or All scenes.' : 'Art adds the props here.'}</EmptyState>
      ) : (
        <div className="lb-sheet">
          <div className="lb-thead lb-itrow lb-itrow--props lb-ithead"><span>Name</span><span>Qty</span><span>Description</span><span>Scenes</span><span className="lb-cclock" /></div>
          {props.map((p) => {
            const editable = canEditPropsFor(b, p.team_id)
            return (
              <SwipeRow key={p.id} label={p.name} canDelete={editable} confirmText="The prop is removed. This cannot be undone."
                onDelete={async () => { const { data, error: e } = await supabase.from('props').delete().eq('id', p.id).select('id'); if (e) throw new Error(errText(e)); if (!data?.length) throw new Error('You do not have permission to do that.'); refresh() }}>
                <div className="lb-itrow lb-itrow--props lb-ccitem is-click" {...rowOpen(() => setOpen({ id: p.id }))}>
                  <button className="lb-shotdesc" onClick={() => setOpen({ id: p.id })} aria-label={`Open ${p.name}`}>{p.name}</button>
                  <span className="lb-shotcell">{p.quantity}</span>
                  <span className="lb-shotcell">{p.description || <span className="lb-muted lb-dash">–</span>}</span>
                  <span className="lb-shotcell">{scenesText(p.all_scenes, links.get(p.id) ?? []) || <span className="lb-muted lb-dash">–</span>}</span>
                  <span className="lb-cclock">{!editable && <span className="lb-rolock" title="Read only"><Icon name="lock" /><span className="lb-sr">Read only</span></span>}</span>
                </div>
              </SwipeRow>
            )
          })}
        </div>
      )}
      {open && (open.id === null || openProp) && (
        <PropDialog key={open.id ?? 'new'} pid={pid} prop={openProp} links={openProp ? links.get(openProp.id) ?? [] : []} sceneOptions={sceneOptions}
          defaultTeam={defaultTeam} onClose={() => setOpen(null)} onSaved={refresh} />
      )}
    </>
  )
}
