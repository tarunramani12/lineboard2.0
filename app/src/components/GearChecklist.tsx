import { useMemo, useState } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import type { Ctx } from './ProjectLayout'
import { Choice, Dialog, EmptyState, Icon, SwipeRow, rowOpen } from './ui'
import { ScenePicker } from './ScenePicker'
import { GEAR_INFO, canEditDept, useDeptGear, type GearItem, type GearSection } from '../lib/deptGear'
import { sceneChoices, scenesText } from '../lib/props'
import { useScenes } from '../lib/project'
import { formatRange, scenesOnAnyDay, useScheduleData } from '../lib/schedule'
import { useShots } from '../lib/shots'
import { saveError } from '../lib/rowsSync'
import { supabase } from '../lib/supabase'
import { buildReportBundle, fileSafe, type Report } from '../lib/reportPdf'
import { PageHeader } from './PageHeader'
import { useReportDownload } from './ReportButton'
import { canDownload } from '../lib/downloads'

const SCHED_KEY = 'lineboard.deptgear.schedule.'
const fmtDate = (d: string | null) => (d ? new Date(d + 'T00:00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : '')

/** The PDF of a gear list: grouped by category, with the Out and In boxes as X marks. */
export function gearReport(a: { project: string; section: GearSection; blockName: string; range: string; items: GearItem[]; links: Map<string, string[]>; scenes: { id: string; label: string }[] }): Report {
  const cols = [{ label: 'Item', w: 24 }, { label: 'Qty', w: 5, align: 'right' as const }, { label: 'Serial no.', w: 11 }, { label: 'Size / rating', w: 10 }, { label: 'Supplier', w: 12 }, { label: 'Out', w: 5 }, { label: 'In', w: 5 }, { label: 'Notes', w: 18 }]
  const cats = [...new Set(a.items.map((i) => i.category || 'Other'))].sort()
  const blocks = cats.map((c) => ({ heading: c, cols, rows: a.items.filter((i) => (i.category || 'Other') === c).map((i) => [i.name, String(i.quantity), i.serial_no, i.size_rating, i.supplier, i.out_done ? 'X' : '', i.in_done ? 'X' : '', i.notes]) }))
  if (!blocks.length) blocks.push({ heading: '', cols, rows: [] })
  const title = a.section === 'camera' ? 'Camera gear checklist' : 'Lighting and grip gear list'
  const scenesOf = (i: GearItem) => (i.all_scenes ? 'All' : (a.links.get(i.id) ?? []).map((sid) => a.scenes.find((x) => x.id === sid)?.label.split('  ')[0] ?? '').filter(Boolean).join(', '))
  const csv = {
    head: ['Category', 'Item', 'Quantity', 'Size or rating', 'Serial number', 'Supplier', 'Prep date', 'Return date', 'Out', 'In', 'Scenes', 'Notes'],
    rows: [...a.items].sort((x, y) => (x.category || 'Other').localeCompare(y.category || 'Other') || x.name.localeCompare(y.name)).map((i) => [i.category || 'Other', i.name, String(i.quantity), i.size_rating, i.serial_no, i.supplier, i.prep_date ?? '', i.return_date ?? '', i.out_done ? 'Yes' : '', i.in_done ? 'Yes' : '', scenesOf(i), i.notes]),
  }
  return { title: `${title}, ${a.blockName}`, subtitle: a.range, meta: a.project, size: 'a4', blocks, csv, footer: `${a.project}, ${title.toLowerCase()}`, landscape: true }
}

function ItemDialog({ section, pid, scheduleId, item, links, sceneOptions, categories, onClose, onSaved }: {
  section: GearSection; pid: string; scheduleId: string; item: GearItem | null; links: string[]; sceneOptions: { id: string; label: string }[]; categories: string[]
  onClose: () => void; onSaved: () => void
}) {
  const { b } = useOutletContext<Ctx>()
  const editable = canEditDept(b, section)
  const [f, setF] = useState({
    name: item?.name ?? '', quantity: String(item?.quantity ?? 1), category: item?.category ?? '', size_rating: item?.size_rating ?? '', serial_no: item?.serial_no ?? '',
    supplier: item?.supplier ?? '', prep_date: item?.prep_date ?? '', return_date: item?.return_date ?? '', notes: item?.notes ?? '',
    out_done: item?.out_done ?? false, in_done: item?.in_done ?? false,
  })
  const [picked, setPicked] = useState<Set<string>>(new Set(links))
  const [allScenes, setAllScenes] = useState(item?.all_scenes ?? false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirm, setConfirm] = useState(false)
  const dis = !editable || busy
  const up = (k: keyof typeof f, v: string | boolean) => setF((x) => ({ ...x, [k]: v }))
  const field = (id: string, text: string, node: React.ReactNode) => <div className="lb-field"><label htmlFor={id}>{text}</label>{node}</div>

  async function save() {
    const q = Number(f.quantity)
    if (!f.name.trim()) { setError('Enter a name.'); return }
    if (!Number.isInteger(q) || q < 1) { setError('The quantity must be a whole number, at least 1.'); return }
    setBusy(true); setError(null)
    try {
      const body = { name: f.name.trim(), quantity: q, category: f.category.trim(), size_rating: f.size_rating, serial_no: f.serial_no, supplier: f.supplier, prep_date: f.prep_date || null, return_date: f.return_date || null, out_done: f.out_done, in_done: f.in_done, notes: f.notes, all_scenes: allScenes }
      let id = item?.id
      if (item) {
        const { data, error: e } = await supabase.from('dept_gear_items').update(body).eq('id', item.id).eq('updated_at', item.updated_at).select('id')
        if (e) throw e
        if (!data?.length) throw new Error('Someone saved this item while you were editing it. Close it and open it again.')
      } else {
        const { data, error: e } = await supabase.from('dept_gear_items').insert({ project_id: pid, schedule_id: scheduleId, section, ...body }).select('id').single()
        if (e) throw e
        id = data.id as string
      }
      if (id) {
        const before = new Set(links)
        const add = [...picked].filter((s) => !before.has(s)), drop = [...before].filter((s) => !picked.has(s))
        if (drop.length) { const { error: e } = await supabase.from('dept_gear_scenes').delete().eq('item_id', id).in('scene_id', drop); if (e) throw e }
        if (add.length) { const { error: e } = await supabase.from('dept_gear_scenes').insert(add.map((scene_id) => ({ item_id: id, scene_id, project_id: pid }))); if (e) throw e }
      }
      onSaved(); onClose()
    } catch (e) { setError(saveError(e)) } finally { setBusy(false) }
  }
  async function remove() {
    if (!item) return
    setBusy(true); setError(null)
    try {
      const { data, error: e } = await supabase.from('dept_gear_items').delete().eq('id', item.id).select('id')
      if (e) throw e
      if (!data?.length) throw new Error('You do not have permission to do that.')
      onSaved(); onClose()
    } catch (e) { setError(saveError(e)) } finally { setBusy(false) }
  }
  return (
    <Dialog bare wide title={item ? 'Edit item' : 'New item'} onClose={onClose}>
      <h2 className="lb-heading" style={{ margin: 0 }}>{item ? item.name : 'Add an item'}</h2>
      <div className="lb-shotgrid">
        {field('dg-name', 'Item', <input id="dg-name" className="lb-input" autoFocus={!item} value={f.name} maxLength={120} disabled={dis} onChange={(e) => up('name', e.target.value)} />)}
        {field('dg-qty', 'Quantity', <input id="dg-qty" type="number" min={1} max={9999} className="lb-input" value={f.quantity} disabled={dis} onChange={(e) => up('quantity', e.target.value)} />)}
      </div>
      {field('dg-cat', 'Category', <Choice id="dg-cat" noun="category" value={f.category} options={categories} disabled={dis} maxLength={60} onChange={(v) => up('category', v)} />)}
      <div className="lb-shotgrid">
        {field('dg-serial', 'Serial no.', <input id="dg-serial" className="lb-input" value={f.serial_no} maxLength={80} disabled={dis} onChange={(e) => up('serial_no', e.target.value)} />)}
        {field('dg-size', 'Size / rating', <input id="dg-size" className="lb-input" value={f.size_rating} maxLength={60} disabled={dis} placeholder={section === 'lighting' ? 'for example 600 W, 4x4, 32 A' : ''} onChange={(e) => up('size_rating', e.target.value)} />)}
        {field('dg-sup', 'Supplier', <input id="dg-sup" className="lb-input" value={f.supplier} maxLength={120} disabled={dis} onChange={(e) => up('supplier', e.target.value)} />)}
      </div>
      <div className="lb-shotgrid">
        {field('dg-prep', 'Prep date', <input id="dg-prep" type="date" className="lb-input" value={f.prep_date} disabled={dis} onChange={(e) => up('prep_date', e.target.value)} />)}
        {field('dg-ret', 'Return date', <input id="dg-ret" type="date" className="lb-input" value={f.return_date} disabled={dis} onChange={(e) => up('return_date', e.target.value)} />)}
      </div>
      <div className="lb-row">
        <label className="lb-check"><input type="checkbox" checked={f.out_done} disabled={dis} onChange={(e) => up('out_done', e.target.checked)} /><span>Out</span></label>
        <label className="lb-check"><input type="checkbox" checked={f.in_done} disabled={dis} onChange={(e) => up('in_done', e.target.checked)} /><span>In</span></label>
      </div>
      <ScenePicker options={sceneOptions} picked={picked} allScenes={allScenes} disabled={dis} onChange={(p, all) => { setPicked(p); setAllScenes(all) }}
        allHint="in this block, including scenes added to it later" emptyText="No scenes are on shoot days in this block yet. Place scenes in Schedule to link them here." />
      {field('dg-notes', 'Notes', <textarea id="dg-notes" className="lb-input lb-textarea" rows={2} maxLength={500} value={f.notes} disabled={dis} onChange={(e) => up('notes', e.target.value)} />)}
      {item && <p className="lb-caption">Last edited {new Date(item.updated_at).toLocaleString()}.</p>}
      {error && <p className="lb-error" role="alert">{error}</p>}
      <div className="lb-actions" style={{ justifyContent: 'space-between' }}>
        <span className="lb-row">{item && editable && <button className="lb-btn lb-btn--danger" disabled={busy} onClick={() => (confirm ? void remove() : setConfirm(true))}>{confirm ? 'Really delete this item' : 'Delete'}</button>}</span>
        <span className="lb-row">{editable && <button className="lb-btn lb-btn--primary" disabled={busy} onClick={() => void save()}>{busy ? 'Saving' : item ? 'Save' : 'Add'}</button>}</span>
      </div>
    </Dialog>
  )
}

/** The list itself, shared by the Camera and the Lighting and grip pages. It draws its own page header; `tabs` is the page's sub page switch. */
export function GearChecklist({ section, tabs }: { section: GearSection; tabs: React.ReactNode }) {
  const { b, pid } = useOutletContext<Ctx>()
  const info = GEAR_INFO[section]
  const qc = useQueryClient()
  const canEdit = canEditDept(b, section)
  const sched = useScheduleData(pid)
  const q = useDeptGear(pid, section)
  const scenesQ = useScenes(pid)
  const shotsQ = useShots(pid)
  const schedules = useMemo(() => sched.data?.schedules ?? [], [sched.data])
  const [chosen, setChosen] = useState<string>(() => { try { return localStorage.getItem(SCHED_KEY + pid) ?? '' } catch { return '' } })
  const current = schedules.find((s) => s.id === chosen) ?? schedules[0]
  const [open, setOpen] = useState<{ id: string | null } | null>(null)
  const [catFilter, setCatFilter] = useState('')
  const [error, setError] = useState<string | null>(null)
  const refresh = () => { void qc.invalidateQueries({ queryKey: ['dept-gear', pid] }) }
  const all = useMemo(() => q.data?.items ?? [], [q.data])
  const links = q.data?.links ?? new Map<string, string[]>()
  const items = all.filter((i) => i.schedule_id === current?.id)
  const sceneRows = useMemo(() => {
    if (!current) return [] as { id: string; label: string }[]
    const ids = scenesOnAnyDay((sched.data?.placements ?? []).filter((p) => p.schedule_id === current.id), (sched.data?.shotPlacements ?? []).filter((p) => p.schedule_id === current.id), shotsQ.data ?? [])
    return sceneChoices(scenesQ.data ?? []).filter((s) => ids.has(s.id))
  }, [current, sched.data, scenesQ.data, shotsQ.data])
  const categories = useMemo(() => [...info.categories, ...new Set(all.map((i) => i.category).filter((c) => c && !info.categories.includes(c)))], [info.categories, all])
  const pdfFile = `${fileSafe(b.project.name)}-${section}-gear-${fileSafe(current?.name ?? 'list')}`
  const pdf = useReportDownload(pdfFile, () => buildReportBundle(gearReport({ project: b.project.name, section, blockName: current?.name ?? '', range: current ? formatRange(current.start_date, current.end_date) : '', items, links, scenes: sceneRows })))
  const outCount = items.filter((i) => i.out_done).length, inCount = items.filter((i) => i.in_done).length
  const title = section === 'camera' ? 'Camera' : 'Lighting and grip'

  async function tick(i: GearItem, key: 'out_done' | 'in_done') {
    setError(null)
    const { data, error: e } = await supabase.from('dept_gear_items').update({ [key]: !i[key] }).eq('id', i.id).eq('updated_at', i.updated_at).select('id')
    if (e) { setError(saveError(e)); return }
    if (!data?.length) { setError('Someone changed this item first. The list is refreshed.') }
    refresh()
  }

  const shown = items.filter((i) => !catFilter || (i.category || 'Other') === catFilter)
  const cats = [...new Set(shown.map((i) => i.category || 'Other'))].sort((a, z) => (info.categories.indexOf(a) + 100 * Number(!info.categories.includes(a))) - (info.categories.indexOf(z) + 100 * Number(!info.categories.includes(z))))
  const openItem = open?.id ? all.find((i) => i.id === open.id) ?? null : null

  const header = (
    <PageHeader title={title}
      info={current ? <><span>{current.name}, {formatRange(current.start_date, current.end_date)}</span><span><b>{items.length}</b> {items.length === 1 ? 'item' : 'items'}</span><span>Out <b>{outCount}</b> / In <b>{inCount}</b></span></> : undefined}
      menu={[
        { label: 'Add item', icon: 'plus', hidden: !canEdit || !current, onClick: () => setOpen({ id: null }) },
        { label: 'Download gear', icon: 'download', hidden: !current || items.length === 0 || !canDownload(b, section), onClick: () => void pdf.go() },
      ]}
      quick={<>{tabs}{current && schedules.length > 1 && (
        <select className="lb-input" style={{ width: 'auto', maxWidth: '100%' }} aria-label="Block" value={current.id} onChange={(e) => { setChosen(e.target.value); try { localStorage.setItem(SCHED_KEY + pid, e.target.value) } catch { /* private window */ } }}>
          {schedules.map((sc) => <option key={sc.id} value={sc.id}>{sc.name}</option>)}
        </select>
      )}</>} />
  )
  if (sched.isLoading || q.isLoading) return <>{header}<p className="lb-caption" role="status">Loading</p></>
  if (!current) return <>{header}<EmptyState title="No block yet" action={<Link className="lb-btn lb-btn--primary" to="../schedule">Open the Schedule</Link>}>Gear lists belong to a block. Create a block first, then come back here.</EmptyState></>
  return (
    <>
      {header}
      {pdf.error && <p className="lb-error" role="alert">{pdf.error}</p>}
      {error && <p className="lb-error" role="alert">{error}</p>}
      <div className="lb-row">
        <select className="lb-input" style={{ width: 'auto' }} aria-label="Category" value={catFilter} onChange={(e) => setCatFilter(e.target.value)}>
          <option value="">All categories</option>{[...new Set(items.map((i) => i.category || 'Other'))].sort().map((c) => <option key={c}>{c}</option>)}
        </select>
        <span style={{ flex: 1 }} />
        <span className="lb-caption">{items.length} {items.length === 1 ? 'line' : 'lines'}, {items.reduce((n, i) => n + i.quantity, 0)} in all</span>
      </div>
      {items.length === 0 ? (
        <EmptyState title="Nothing on this list yet">{canEdit ? 'Add items one at a time.' : `The ${section === 'camera' ? 'Camera' : 'Lighting and grip'} department adds its gear here.`}</EmptyState>
      ) : (
        <div className="lb-sheet">
          <div className="lb-thead lb-dgrow lb-dghead"><span>Item</span><span>Qty</span><span>{section === 'lighting' ? 'Size / rating' : 'Serial no.'}</span><span>Supplier</span><span>Return</span><span>Out</span><span>In</span><span>Scenes</span><span className="lb-cclock" /></div>
          {cats.map((c) => (
            <div key={c}>
              <div className="lb-dgcat">{c}</div>
              {shown.filter((i) => (i.category || 'Other') === c).map((i) => (
                <SwipeRow key={i.id} label={i.name} canDelete={canEdit} confirmText="The item is removed from this list. This cannot be undone."
                  onDelete={async () => { const { data, error: e } = await supabase.from('dept_gear_items').delete().eq('id', i.id).select('id'); if (e) throw new Error(saveError(e)); if (!data?.length) throw new Error('You do not have permission to do that.'); refresh() }}>
                  <div className="lb-dgrow lb-ccitem is-click" {...rowOpen(() => setOpen({ id: i.id }))}>
                    <button className="lb-shotdesc" onClick={() => setOpen({ id: i.id })} aria-label={`Open ${i.name}`}>{i.name}</button>
                    <span className="lb-shotcell">{i.quantity}</span>
                    <span className="lb-shotcell">{(section === 'lighting' ? i.size_rating : i.serial_no) || <span className="lb-muted lb-dash">–</span>}</span>
                    <span className="lb-shotcell">{i.supplier || <span className="lb-muted lb-dash">–</span>}</span>
                    <span className="lb-shotcell">{fmtDate(i.return_date) || <span className="lb-muted lb-dash">–</span>}</span>
                    <input type="checkbox" className="lb-cellcheck" aria-label={`${i.name} out`} checked={i.out_done} disabled={!canEdit} onChange={() => void tick(i, 'out_done')} />
                    <input type="checkbox" className="lb-cellcheck" aria-label={`${i.name} in`} checked={i.in_done} disabled={!canEdit} onChange={() => void tick(i, 'in_done')} />
                    <span className="lb-shotcell">{scenesText(i.all_scenes, links.get(i.id) ?? []) || <span className="lb-muted lb-dash">–</span>}</span>
                    <span className="lb-cclock">{!canEdit && <span className="lb-rolock" title="Read only"><Icon name="eye" /><span className="lb-sr">Read only</span></span>}</span>
                  </div>
                </SwipeRow>
              ))}
            </div>
          ))}
          {shown.length === 0 && <p className="lb-caption" style={{ padding: 16 }}>No lines match.</p>}
        </div>
      )}
      {open && (open.id === null || openItem) && (
        <ItemDialog key={open.id ?? 'new'} section={section} pid={pid} scheduleId={current.id} item={openItem} links={openItem ? links.get(openItem.id) ?? [] : []}
          sceneOptions={sceneRows} categories={categories} onClose={() => setOpen(null)} onSaved={refresh} />
      )}
    </>
  )
}
