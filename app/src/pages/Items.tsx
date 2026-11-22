import { useMemo, useState } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { navState, type Ctx } from '../components/ProjectLayout'
import { Choice, EmptyState, Icon, SwipeRow, rowOpen, Dialog } from '../components/ui'
import { friendlyError } from '../lib/errors'
import { KINDS, canEditItemFor, teamsIEditItems, useItems, type Item } from '../lib/items'
import { scenesText, sceneChoices } from '../lib/props'
import { ScenePicker } from '../components/ScenePicker'
import { isOwnerOrAdmin, useScenes } from '../lib/project'
import { formatRange, scenesOnAnyDay, useScheduleData } from '../lib/schedule'
import { useShots } from '../lib/shots'
import { SECTIONS } from '../lib/sections'
import { useReportDownload } from '../components/ReportButton'
import { PageHeader } from '../components/PageHeader'
import { canDownload } from '../lib/downloads'
import { buildReportPdf, fileSafe } from '../lib/reportPdf'
import { itemsReport } from '../lib/reports'
import { supabase } from '../lib/supabase'

const errText = (e: unknown) => (e instanceof Error && !('code' in e) ? e.message : friendlyError(e))
const SCHED_KEY = 'lineboard.items.schedule.'

interface DialogProps {
  pid: string; scheduleId: string; item: Item | null; links: string[]
  sceneOptions: { id: string; label: string }[]; categories: string[]; defaultTeam: string
  onClose: () => void; onSaved: () => void
}

function ItemDialog({ pid, scheduleId, item, links, sceneOptions, categories, defaultTeam, onClose, onSaved }: DialogProps) {
  const { b } = useOutletContext<Ctx>()
  const info = KINDS.equipment
  const mine = teamsIEditItems(b, 'equipment')
  const editable = item ? canEditItemFor(b, 'equipment', item.team_id) : mine.length > 0
  const [name, setName] = useState(item?.name ?? '')
  const [qty, setQty] = useState(String(item?.quantity ?? 1))
  const [category, setCategory] = useState(item?.category ?? '')
  const [description, setDescription] = useState(item?.description ?? '')
  const [notes, setNotes] = useState(item?.notes ?? '')
  const [teamId] = useState(item?.team_id ?? defaultTeam)
  const [picked, setPicked] = useState<Set<string>>(new Set(links))
  const [allScenes, setAllScenes] = useState(item?.all_scenes ?? false)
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
      const body = { name: name.trim(), quantity: q, category: category.trim(), description: description.trim(), notes, all_scenes: allScenes }
      let id = item?.id
      if (item) {
        const patch: Record<string, unknown> = { ...body }
        if (teamId !== item.team_id) patch.team_id = teamId
        const { data, error: e } = await supabase.from('schedule_items').update(patch).eq('id', item.id).eq('updated_at', item.updated_at).select('id')
        if (e) throw e
        if (!data?.length) throw new Error('Someone saved this item while you were editing it. Close it and open it again.')
      } else {
        const { data, error: e } = await supabase.from('schedule_items').insert({ project_id: pid, schedule_id: scheduleId, kind: 'equipment', team_id: teamId, ...body }).select('id').single()
        if (e) throw e
        id = data.id as string
      }
      if (id) {
        const before = new Set(links)
        const add = [...picked].filter((s) => !before.has(s)), drop = [...before].filter((s) => !picked.has(s))
        if (drop.length) { const { error: e } = await supabase.from('schedule_item_scenes').delete().eq('item_id', id).in('scene_id', drop); if (e) throw e }
        if (add.length) { const { error: e } = await supabase.from('schedule_item_scenes').insert(add.map((scene_id) => ({ item_id: id, scene_id, project_id: pid }))); if (e) throw e }
      }
      onSaved(); onClose()
    } catch (e) { setError(errText(e)) } finally { setBusy(false) }
  }
  async function remove() {
    if (!item) return
    setBusy(true); setError(null)
    try {
      const { data, error: e } = await supabase.from('schedule_items').delete().eq('id', item.id).select('id')
      if (e) throw e
      if (!data?.length) throw new Error('You do not have permission to do that.')
      onSaved(); onClose()
    } catch (e) { setError(errText(e)) } finally { setBusy(false) }
  }
  const field = (id: string, text: string, node: React.ReactNode, hint?: string) => <div className="lb-field"><label htmlFor={id}>{text}</label>{node}{hint && <span className="lb-caption">{hint}</span>}</div>

  return (
    <Dialog bare wide title={item ? `Edit ${info.one}` : `New ${info.one}`} onClose={onClose}>
        <h2 className="lb-heading" style={{ margin: 0 }}>{item ? item.name : 'Add gear'}</h2>
        <div className="lb-shotgrid">
          {field('it-name', 'Name', <input id="it-name" className="lb-input" autoFocus={!item} value={name} maxLength={120} disabled={dis} onChange={(e) => setName(e.target.value)} />)}
          {field('it-qty', 'Quantity', <input id="it-qty" type="number" min={1} max={9999} className="lb-input" value={qty} disabled={dis} onChange={(e) => setQty(e.target.value)} />, 'At least 1.')}
        </div>
        {field('it-cat', 'Category', <Choice id="it-cat" noun="category" value={category} options={categories} disabled={dis} maxLength={60} onChange={setCategory} />)}
        {field('it-desc', 'Description', <textarea id="it-desc" className="lb-input lb-textarea" rows={2} maxLength={500} value={description} disabled={dis} onChange={(e) => setDescription(e.target.value)} />)}
        <ScenePicker options={sceneOptions} picked={picked} allScenes={allScenes} disabled={dis} onChange={(p, all) => { setPicked(p); setAllScenes(all) }}
          allHint="in this block, including scenes added to it later" emptyText="No scenes are on shoot days in this block yet. Place scenes in Schedule to link them here." />
        {field('it-notes', 'Notes', <textarea id="it-notes" className="lb-input lb-textarea" rows={2} maxLength={500} value={notes} disabled={dis} onChange={(e) => setNotes(e.target.value)} />)}
        {item && <p className="lb-caption">Last edited {new Date(item.updated_at).toLocaleString()}.</p>}
        {error && <p className="lb-error" role="alert">{error}</p>}
        <div className="lb-actions" style={{ justifyContent: 'space-between' }}>
          <span className="lb-row">{item && editable && <button className="lb-btn lb-btn--danger" disabled={busy} onClick={() => (confirm ? void remove() : setConfirm(true))}>{confirm ? 'Really delete this item' : 'Delete'}</button>}</span>
          <span className="lb-row"><button className="lb-btn" onClick={onClose}>Close</button>{editable && <button className="lb-btn lb-btn--primary" disabled={busy} onClick={save}>{busy ? 'Saving' : item ? 'Save' : 'Add'}</button>}</span>
        </div>
      </Dialog>
  )
}

export default function ItemsPage() {
  const { b, pid } = useOutletContext<Ctx>()
  const info = KINDS.equipment
  const qc = useQueryClient()
  const def = SECTIONS.find((s) => s.path === info.path)!
  const st = navState(b, def)
  const mine = teamsIEditItems(b, 'equipment')
  const sched = useScheduleData(pid)
  const itemsQ = useItems(pid, 'equipment', false)
  const scenesQ = useScenes(pid)
  const shotsQ = useShots(pid)
  const schedules = useMemo(() => sched.data?.schedules ?? [], [sched.data])
  const [chosen, setChosen] = useState<string>(() => { try { return localStorage.getItem(SCHED_KEY + pid) ?? '' } catch { return '' } })
  const current = schedules.find((s) => s.id === chosen) ?? schedules[0]
  const [open, setOpen] = useState<{ id: string | null } | null>(null)
  const [catFilter, setCatFilter] = useState('')
  const [note, setNote] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [copyFrom, setCopyFrom] = useState('')
  const [busy, setBusy] = useState(false)
  const refresh = () => { void qc.invalidateQueries({ queryKey: ['items', pid] }) }
  function choose(id: string) { setChosen(id); setNote(null); try { localStorage.setItem(SCHED_KEY + pid, id) } catch { /* private window */ } }

  const all = useMemo(() => itemsQ.data?.items ?? [], [itemsQ.data])
  const links = itemsQ.data?.links ?? new Map<string, string[]>()
  const items = all.filter((i) => i.schedule_id === current?.id)
  // The scenes a block's gear can be linked to: the scenes placed on its shoot days
  const sceneRows = useMemo(() => {
    if (!current) return [] as { id: string; label: string }[]
    const ids = scenesOnAnyDay((sched.data?.placements ?? []).filter((p) => p.schedule_id === current.id), (sched.data?.shotPlacements ?? []).filter((p) => p.schedule_id === current.id), shotsQ.data ?? [])
    const all = sceneChoices(scenesQ.data ?? [])
    return all.filter((s) => ids.has(s.id))
  }, [current, sched.data, scenesQ.data, shotsQ.data])
  const categories = useMemo(() => [...info.categories, ...new Set(all.map((i) => i.category).filter((c) => c && !info.categories.includes(c)))], [info.categories, all])
  const own = mine.find((t) => b.myLinks.some((l) => l.team_id === t.id))
  const defaultTeam = (own ?? mine.find((t) => t.role_tag === 'camera') ?? mine[0])?.id ?? ''

  const pdf = useReportDownload(current ? `${fileSafe(b.project.name)}-${info.path}-${fileSafe(current.name)}` : 'list',
    (size) => current ? buildReportPdf(itemsReport({ project: b.project.name, size, kind: 'equipment', schedule: current, items, costs: null, teams: b.teams, links, scenes: scenesQ.data ?? [] })) : Promise.reject(new Error('No schedule yet.')))
  if (st.locked) {
    return (
      <>
        <PageHeader title={info.title} />
        <EmptyState title={`${info.title} is not open to your team`} action={isOwnerOrAdmin(b) ? <Link className="lb-btn" to="../team">Open Team and access</Link> : undefined}>The admin can change this in Team and access.</EmptyState>
      </>
    )
  }

  // Retrieve from block: the database copies the gear (with its scenes, without All scenes, notes and the rest) and skips what the block already has.
  async function retrieve() {
    if (!current || !copyFrom) return
    setBusy(true); setError(null); setNote(null)
    const { data, error: e } = await supabase.rpc('retrieve_gear', { from_schedule: copyFrom, to_schedule: current.id })
    setBusy(false)
    if (e) { setError(errText(e)); return }
    const r = data as { added: number; skipped: number }
    setNote(`${r.added} ${r.added === 1 ? 'item' : 'items'} retrieved${r.skipped ? `. ${r.skipped} already in this block, left as they were` : ''}.`)
    setCopyFrom(''); refresh()
  }

  const shown = items.filter((i) => !catFilter || i.category === catFilter)
  const openItem = open?.id ? all.find((i) => i.id === open.id) ?? null : null
  const total = items.reduce((n, i) => n + i.quantity, 0)
  const earlier = schedules.filter((s) => s.id !== current?.id)

  return (
    <>
      <PageHeader title={info.title}
        info={current ? <><span>{current.name}, {formatRange(current.start_date, current.end_date)}</span><span><b>{items.length}</b> {items.length === 1 ? 'item' : 'items'}</span></> : undefined}
        menu={st.locked || !current ? undefined : [
          { label: 'Add gear', icon: 'plus', hidden: mine.length === 0, onClick: () => setOpen({ id: null }) },
          { label: 'Download gear PDF', icon: 'download', hidden: items.length === 0 || !canDownload(b, 'gear'), onClick: () => void pdf.go() },
        ]}
        quick={current && schedules.length > 1 ? (
          <select className="lb-input" style={{ width: 'auto', maxWidth: '100%' }} aria-label="Block" value={current.id} onChange={(e) => choose(e.target.value)}>
            {schedules.map((sc) => <option key={sc.id} value={sc.id}>{sc.name}</option>)}
          </select>
        ) : undefined} />
      {pdf.error && <p className="lb-error" role="alert">{pdf.error}</p>}
      {error && <p className="lb-error" role="alert">{error}</p>}
      {note && <p className="lb-caption" role="status">{note}</p>}
      {sched.isLoading || itemsQ.isLoading ? <p className="lb-caption" role="status">Loading</p> : !current ? (
        <EmptyState title="No block yet" action={<Link className="lb-btn lb-btn--primary" to="../schedule">Open the Schedule</Link>}>Gear lists belong to a block. Create a block first, then come back here.</EmptyState>
      ) : (
        <>
          {mine.length > 0 && earlier.length > 0 && (
            <div className="lb-row">
              <select className="lb-input" style={{ width: 'auto', maxWidth: '100%' }} aria-label="Retrieve from block" value={copyFrom} onChange={(e) => setCopyFrom(e.target.value)}>
                <option value="">Retrieve from block…</option>
                {earlier.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
              <button className="lb-btn" disabled={!copyFrom || busy} onClick={() => void retrieve()}>Retrieve</button>
              <span className="lb-caption">Copies that block's gear here with its scenes. Anything already in this block stays and is not copied twice.</span>
            </div>
          )}

          <div className="lb-row">
            <select className="lb-input" style={{ width: 'auto' }} aria-label="Category" value={catFilter} onChange={(e) => setCatFilter(e.target.value)}>
              <option value="">All categories</option>{[...new Set(items.map((i) => i.category).filter(Boolean))].sort().map((c) => <option key={c}>{c}</option>)}
            </select>
            <span style={{ flex: 1 }} />
            <span className="lb-caption">{items.length} {items.length === 1 ? 'line' : 'lines'}, {total} in all</span>
          </div>

          {items.length === 0 ? (
            <EmptyState title="No gear in this block yet">{mine.length > 0 ? `Add items one at a time${earlier.length ? ', or retrieve them from an earlier block' : ''}.` : 'The departments that edit gear add it here.'}</EmptyState>
          ) : (
            <div className="lb-sheet">
              <div className="lb-thead lb-itrow lb-ithead"><span>Name</span><span>Qty</span><span>Category</span><span>Description</span><span>Scenes</span><span className="lb-cclock" /></div>
              {shown.map((i) => {
                const editable = canEditItemFor(b, 'equipment', i.team_id)
                return (
                  <SwipeRow key={i.id} label={i.name} canDelete={editable} confirmText="The item is removed from this block. This cannot be undone."
                    onDelete={async () => { const { data, error: e } = await supabase.from('schedule_items').delete().eq('id', i.id).select('id'); if (e) throw new Error(errText(e)); if (!data?.length) throw new Error('You do not have permission to do that.'); refresh() }}>
                  <div className="lb-itrow lb-ccitem is-click" {...rowOpen(() => setOpen({ id: i.id }))}>
                    <button className="lb-shotdesc" onClick={() => setOpen({ id: i.id })} aria-label={`Open ${i.name}`}>{i.name}</button>
                    <span className="lb-shotcell">{i.quantity}</span>
                    <span className="lb-shotcell">{i.category || <span className="lb-muted lb-dash">–</span>}</span>
                    <span className="lb-shotcell">{i.description || <span className="lb-muted lb-dash">–</span>}</span>
                    <span className="lb-shotcell">{scenesText(i.all_scenes, links.get(i.id) ?? []) || <span className="lb-muted lb-dash">–</span>}</span>
                    <span className="lb-cclock">{!editable && <span className="lb-rolock" title="Read only"><Icon name="lock" /><span className="lb-sr">Read only</span></span>}</span>
                  </div>
                  </SwipeRow>
                )
              })}
              {shown.length === 0 && <p className="lb-caption" style={{ padding: 16 }}>No lines match.</p>}
            </div>
          )}

          {open && (open.id === null || openItem) && (
            <ItemDialog key={open.id ?? 'new'} pid={pid} scheduleId={current.id} item={openItem}
              links={openItem ? links.get(openItem.id) ?? [] : []} sceneOptions={sceneRows}
              categories={categories} defaultTeam={defaultTeam} onClose={() => setOpen(null)} onSaved={refresh} />
          )}
        </>
      )}
    </>
  )
}

export const EquipmentPage = () => <ItemsPage />
