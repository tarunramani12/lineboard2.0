import { useEffect, useMemo, useState, type ReactElement, type ReactNode } from 'react'
import { Link, useLocation, useNavigate, useOutletContext } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { navState, type Ctx } from '../components/ProjectLayout'
import { Badge, Banner, Dialog, EmptyState, Icon, LockButton, useAction } from '../components/ui'
import { SceneNav } from '../components/SceneNav'
import { Mark, SceneFind, useSceneFind } from '../components/SceneFind'
import { matchScene, sceneText } from '../lib/sceneSearch'
import { PageHeader } from '../components/PageHeader'
import { canDownload } from '../lib/downloads'
import { ScriptEditor } from '../components/ScriptEditor'
import { useMedia } from '../components/ProjectLayout'
import { removeFolder } from '../lib/storyboard'
import { LINES_PER_PAGE, estimateLines, type Element } from '../lib/fountain'
import { buildPdf, layoutScript, toFdx, toFountainFile, type ExportScene } from '../lib/exportScript'
import { friendlyError } from '../lib/errors'
import { isOwner, isOwnerOrAdmin, levelFor, useScenes } from '../lib/project'
import {
  acquireLock, canReadScene, revisionColour, revisionLabel,
  useMyScriptAccess, useSceneLocks, useSceneTexts, type SceneText,
} from '../lib/script'
import { SECTIONS } from '../lib/sections'
import { supabase } from '../lib/supabase'
import { useScriptZoom, ZOOM_STEPS } from '../lib/zoom'
import { ScriptDetails } from '../components/ScriptDetails'
import { canEditBreakdown } from '../lib/breakdown'
import { canEditBibleArea, useBibleFormat } from '../lib/bible'
import type { Scene } from '../lib/types'
import type { CSSProperties } from 'react'

function pagesText(lines: number): string {
  const n = Math.max(0.1, lines / LINES_PER_PAGE)
  return n < 1 ? 'less than a page' : n < 1.5 ? 'a page' : `${Math.round(n)} pages`
}
const aboutPages = (lines: number) => { const t = pagesText(lines); return t.startsWith('less') ? t.replace(/^l/, 'L') : `About ${t}` }

/** Lines changed after the lock carry a revision mark: a coloured bar and an asterisk in the margin. */
function markProps(e: Element): { 'data-rev'?: number; style?: CSSProperties; title?: string } {
  if (!e.rev) return {}
  return { 'data-rev': e.rev, style: { '--rev': revisionColour(e.rev) } as CSSProperties, title: `Changed in the ${revisionLabel(e.rev)} revision` }
}

/** Standard screenplay layout for a list of typed elements. */
function Screenplay({ elements, query = '' }: { elements: Element[]; query?: string }) {
  const blocks: { key: number; node: ReactElement }[] = []
  let i = 0
  while (i < elements.length) {
    const e = elements[i]
    if (e.kind === 'character') {
      const start = i
      const group: ReactElement[] = [<p key={i} className="lb-sp-char" {...markProps(e)}><Mark text={e.text} query={query} /></p>]
      i++
      while (i < elements.length && (elements[i].kind === 'dialogue' || elements[i].kind === 'parenthetical')) {
        const d = elements[i]
        group.push(<p key={i} className={d.kind === 'dialogue' ? 'lb-sp-dlg' : 'lb-sp-par'} {...markProps(d)}><Mark text={d.text} query={query} /></p>)
        i++
      }
      blocks.push({ key: start, node: <div className="lb-sp-group">{group}</div> })
    } else {
      blocks.push({ key: i, node: <p className={e.kind === 'transition' ? 'lb-sp-trans' : 'lb-sp-act'} {...markProps(e)}><Mark text={e.text} query={query} /></p> })
      i++
    }
  }
  return <div className="lb-sp">{blocks.map((b) => <div key={b.key}>{b.node}</div>)}</div>
}

export default function Script() {
  const { b, pid } = useOutletContext<Ctx>()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const routeState = useLocation().state as { imported?: number; draft?: string } | null
  const imported = routeState?.imported
  const draftNote = routeState?.draft
  const sq = useScenes(pid)
  const scenes = useMemo(() => sq.data ?? [], [sq.data])
  const everything = isOwnerOrAdmin(b)
  const access = useMyScriptAccess(b.me.id, everything)
  const ids = useMemo(() => scenes.map((s) => s.id), [scenes])
  const texts = useSceneTexts(pid, ids)
  const locks = useSceneLocks(pid, ids)
  const level = levelFor(b, 'script')
  const canEdit = level === 'edit'
  const locked = b.project.script_locked
  const zoom = useScriptZoom()
  const find = useSceneFind()
  const [zoomOpen, setZoomOpen] = useState(false)
  const bibleQ = useBibleFormat(pid, true)   // the target runtime lives in the Project bible; people who cannot read it simply get nothing back
  const [runtimeDlg, setRuntimeDlg] = useState(false)
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [runtimeDraft, setRuntimeDraft] = useState('')
  const runtimeAct = useAction()
  const runtime = bibleQ.data?.runtime_target ?? ''
  const canSetRuntime = canEditBibleArea(b, 'format')
  const openRuntime = () => { runtimeAct.setError(null); setRuntimeDraft(runtime); setRuntimeDlg(true) }
  async function saveRuntime() {
    const ok = await runtimeAct.run(async () => {
      const { error } = await supabase.from('project_bible').upsert({ project_id: pid, runtime_target: runtimeDraft.trim() }, { onConflict: 'project_id' })
      if (error) throw error
      await qc.invalidateQueries({ queryKey: ['bible', pid] })
      return true
    }, friendlyError)
    if (ok) setRuntimeDlg(false)
  }
  const def = SECTIONS.find((s) => s.path === 'script')!
  const st = navState(b, def)
  const [editing, setEditing] = useState<string | null>(null)
  const [writing, setWriting] = useState<{ after: string | null } | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [initialFor, setInitialFor] = useState<SceneText | undefined>(undefined)

  const nameOf = (uid: string) => b.people.find((p) => p.account_id === uid)?.name ?? 'Someone'
  const readable = (id: string) => canReadScene(everything, access.data, id)
  const refresh = () => {
    for (const k of ['scenes', 'scene_text', 'scene_locks']) void qc.invalidateQueries({ queryKey: [k, pid] })
    void qc.invalidateQueries({ queryKey: ['project', pid] })
  }

  async function startEdit(s: Scene) {
    setNotice(null)
    try {
      const r = await acquireLock(s.id)
      if (!r.mine) { setNotice(`${r.name ?? 'Someone'} is writing ${s.display_number ? 'scene ' + s.display_number : 'this scene'} right now. Try again in a moment.`); refresh(); return }
      // read the freshest text after the lock is ours
      const t = await supabase.from('scene_text').select('scene_id, elements, rev, updated_at').eq('scene_id', s.id).maybeSingle()
      setInitialFor((t.data as SceneText | null) ?? undefined)
      setWriting(null); setEditing(s.id)
    } catch (e) { setNotice(friendlyError(e)) }
  }
  function startWriting(after: string | null) {
    setNotice(null); setEditing(null); setInitialFor(undefined); setWriting({ after })
  }
  function done(changed: boolean) {
    setEditing(null); setWriting(null); setInitialFor(undefined)
    if (changed) setNotice(null)
    refresh()
  }
  const [nextRevDialog, setNextRevDialog] = useState(false)
  const revAct = useAction()
  const canStartRevision = locked && isOwnerOrAdmin(b)
  async function startNextRevision() {
    const ok = await revAct.run(async () => {
      const { error } = await supabase.rpc('start_next_revision', { pid })
      if (error) throw error
      return true
    }, friendlyError)
    if (ok) { setNextRevDialog(false); refresh() }
  }

  const active = scenes.filter((s) => s.status === 'active')
  const totalLines = active.reduce((n, s) => {
    const t = texts.data?.get(s.id)
    return t ? n + estimateLines(s.heading, t.elements) : n
  }, 0)

  const [exportOpen, setExportOpen] = useState(false)
  const [exporting, setExporting] = useState<string | null>(null)
  const [exportError, setExportError] = useState<string | null>(null)
  const fileBase = b.project.name.replace(/[^\w-]+/g, '_') || 'script'
  function exportScenes(): ExportScene[] {
    // only what this person may read; omitted scenes have no text to hide
    return scenes.filter((s) => s.status === 'omitted' || readable(s.id)).map((s) => ({
      number: s.display_number, heading: s.heading, omitted: s.status === 'omitted',
      elements: texts.data?.get(s.id)?.elements ?? [], revisedIn: s.revised_in,
    }))
  }
  function download(blob: Blob, name: string) {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = name
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }
  async function runExport(kind: 'pdf' | 'fdx' | 'fountain') {
    setExporting(kind); setExportError(null)
    try {
      const sc = exportScenes()
      if (kind === 'pdf') {
        const blob = await buildPdf(layoutScript(sc), { title: b.project.name, revision: locked ? revisionLabel(b.project.revision_no) : null })
        download(blob, `${fileBase}.pdf`)
      } else if (kind === 'fdx') {
        download(new Blob([toFdx(sc)], { type: 'application/xml' }), `${fileBase}.fdx`)
      } else {
        download(new Blob([toFountainFile(sc)], { type: 'text/plain;charset=utf-8' }), `${fileBase}.fountain`)
      }
      setExportOpen(false)
    } catch (e) { setExportError(friendlyError(e)) } finally { setExporting(null) }
  }

  const phone = useMedia('(max-width: 639px)')
  const navAct = useAction()
  const [lockDialog, setLockDialog] = useState(false)
  const canWrite = canEdit && !writing && !editing
  const menuItems = [
    { label: 'Write a scene', icon: 'plus' as const, hidden: !canWrite, onClick: () => startWriting(null) },
    { label: scenes.length ? 'Import a new draft' : 'Import a script', icon: 'download' as const, hidden: !isOwner(b) || Boolean(writing), onClick: () => navigate('import') },
    { label: 'Download the script', icon: 'download' as const, hidden: !(active.length > 0) || !canDownload(b, 'script'), onClick: () => { setExportError(null); setExportOpen(true) } },
    { label: 'Script details', icon: 'pencil' as const, onClick: () => setDetailsOpen(true) },
    { label: 'Start next revision', icon: 'pencil' as const, hidden: !canStartRevision, onClick: () => setNextRevDialog(true) },
    // On a phone the target runtime text stays on the page and its Set or Change action lives here; larger screens keep the small button beside the text.
    { label: runtime ? 'Change target runtime' : 'Set target runtime', icon: 'pencil' as const, hidden: !canSetRuntime, onClick: openRuntime },
    // The lock lives in this menu on a phone; larger screens keep the button beside the status badge.
    { label: locked ? 'Unlock script' : 'Lock script', icon: (locked ? 'unlock' : 'lock') as 'unlock' | 'lock', hidden: !isOwner(b), onClick: () => { navAct.setError(null); setLockDialog(true) } },
  ]
  // The info bar shows facts only; every action is in the hamburger (menuItems); the quick bar holds search, scenes and zoom.
  const info = (
    <>
      {locked ? <Badge kind="locked">Locked</Badge> : <Badge kind="plain">Unlocked</Badge>}
      {locked && <span className="lb-revtag" style={{ '--rev': revisionColour(b.project.revision_no) } as CSSProperties} title="Changes saved now are marked in this revision">Revision: {revisionLabel(b.project.revision_no)}</span>}
      {!st.locked && totalLines > 0 && <span className="lb-phone-hide">{aboutPages(totalLines)}</span>}
      {!st.locked && runtime && <span className="lb-phone-hide">Target <b>{runtime}</b></span>}
    </>
  )
  const header = (quick?: ReactNode) => <PageHeader title="Script" info={info} menu={st.locked ? undefined : menuItems} quick={quick} />


  // ---- the scene list beside the script
  const wideScreen = useMedia('(min-width: 1200px)')
  const [navPref, setNavPref] = useState<'0' | '1' | null>(() => { try { const v = localStorage.getItem('lb-scenenav'); return v === '1' || v === '0' ? v : null } catch { return null } })
  const navCollapsed = navPref === null ? !wideScreen : navPref === '1'
  const toggleNav = () => { const next = navCollapsed ? '0' : '1'; try { localStorage.setItem('lb-scenenav', next) } catch { /* private window */ } setNavPref(next) }
  const [sheetOpen, setSheetOpen] = useState(false)
  const [activeId, setActiveId] = useState<string | null>(null)
  const sceneKey = scenes.map((s) => s.id).join(',')
  useEffect(() => {
    const els = scenes.map((s) => document.getElementById(`scene-${s.id}`)).filter((e): e is HTMLElement => Boolean(e))
    if (!els.length || typeof IntersectionObserver === 'undefined') return
    const seen = new Map<string, number>()
    const io = new IntersectionObserver((entries) => {
      for (const en of entries) { if (en.isIntersecting) seen.set(en.target.id, en.boundingClientRect.top); else seen.delete(en.target.id) }
      const first = [...seen.entries()].sort((a, z) => a[1] - z[1])[0]
      if (first) setActiveId(first[0].replace('scene-', ''))
    }, { rootMargin: '-72px 0px -60% 0px' })
    els.forEach((e) => io.observe(e))
    return () => io.disconnect()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sceneKey, st.locked, editing, writing])
  function goTo(id: string) {
    setActiveId(id); setSheetOpen(false)
    document.getElementById(`scene-${id}`)?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' })
  }
  async function deleteScene(sc: Scene) {
    // storyboard pictures of this scene's shots go with it
    const { data: sh } = await supabase.from('shots').select('id').eq('scene_id', sc.id)
    for (const x of sh ?? []) await removeFolder(`${pid}/${x.id}`).catch(() => undefined)
    const { error } = await supabase.from('scenes').delete().eq('id', sc.id)
    if (error) throw new Error(friendlyError(error))
    refresh()
  }
  async function setStatus(sc: Scene, status: 'active' | 'omitted') {
    await navAct.run(async () => {
      const { error } = await supabase.from('scenes').update({ status }).eq('id', sc.id)
      if (error) throw error
      refresh()
    }, friendlyError)
  }
  async function toggleLock() {
    const ok = await navAct.run(async () => {
      // Locking numbers every scene in script order, then freezes the numbers (one step in the database).
      const { error } = locked ? await supabase.from('projects').update({ script_locked: false }).eq('id', pid) : await supabase.rpc('lock_script', { pid })
      if (error) throw error
      return true
    }, friendlyError)
    if (ok) { refresh(); setLockDialog(false) }
  }
  const navProps = { scenes, activeId, onGo: goTo, canEdit, locked, onDelete: deleteScene, onStatus: setStatus }

  // Search: number, heading and, only for scenes this person may read, the words. Locked and omitted scenes match on the heading alone.
  const found = (s: Scene, idx: number) => matchScene(find.q, {
    number: s.display_number ?? idx + 1, heading: s.heading,
    text: s.status !== 'omitted' && readable(s.id) ? sceneText(texts.data?.get(s.id)?.elements ?? []) : undefined,
  })
  const shownCount = find.q ? scenes.filter(found).length : scenes.length
  const quickBar = scenes.length > 0 ? (
    <>
      {isOwner(b) && <LockButton locked={locked} noun="script" onClick={() => { navAct.setError(null); setLockDialog(true) }} />}
      {phone
        ? <button type="button" className="lb-btn lb-btn--icon" aria-label={`Scenes, ${active.length}`} title="Scenes" aria-haspopup="dialog" onClick={() => setSheetOpen(true)}><Icon name="scenes" /></button>
        : <button type="button" className="lb-btn lb-btn--icon" aria-label={navCollapsed ? 'Show the scene list' : 'Hide the scene list'} title={navCollapsed ? 'Show the scene list' : 'Hide the scene list'} aria-pressed={!navCollapsed} onClick={toggleNav}><Icon name="scenes" /></button>}
      <SceneFind find={find} shown={shownCount} />
      {!find.open && (
        <div className="lb-zoomwrap">
          {zoomOpen && (
            <div className="lb-zoom-menu" role="listbox" aria-label="Zoom level">
              {[...ZOOM_STEPS].reverse().map((z) => (
                <button key={z} type="button" role="option" aria-selected={zoom.value === z} className={zoom.value === z ? 'is-on' : ''} onClick={() => { zoom.setValue(z); setZoomOpen(false) }}>{z}%</button>
              ))}
              <button type="button" role="option" aria-selected={zoom.value === 'fit'} className={zoom.value === 'fit' ? 'is-on' : ''} onClick={() => { zoom.setValue('fit'); setZoomOpen(false) }}>Fit width</button>
            </div>
          )}
          <button type="button" className="lb-zoom-pill" aria-haspopup="listbox" aria-expanded={zoomOpen} aria-label={`Zoom ${zoom.percent} percent`} title="Zoom (Ctrl or Cmd and plus or minus)" onClick={() => setZoomOpen((v) => !v)}>{zoom.percent}%</button>
        </div>
      )}
    </>
  ) : undefined
  if (st.locked) {
    return (
      <>
        {header()}
        <EmptyState title="The script is not open to your team"
          action={isOwnerOrAdmin(b) ? <Link className="lb-btn" to="../team">Open Team and access</Link> : undefined}>
          The admin can change this in Team and access.
        </EmptyState>
      </>
    )
  }

  return (
    <>
      {header(quickBar)}
      {navAct.error && !lockDialog && <p className="lb-error" role="alert">{navAct.error}</p>}
      <div className={'lb-scriptlayout' + (phone || scenes.length === 0 ? ' is-single' : '') + (navCollapsed ? ' is-collapsed' : '')}>
      {!phone && scenes.length > 0 && <aside className="lb-scenenav-wrap"><SceneNav {...navProps} collapsed={navCollapsed} onToggle={toggleNav} /></aside>}
      <div className="lb-scriptmain" ref={zoom.setEl}>
      {draftNote ? <Banner lead="New draft">{draftNote} Changed scenes are tagged with the revision, and numbers did not move.</Banner> : null}
      {imported ? <Banner lead="Imported">{imported} {imported === 1 ? 'scene was' : 'scenes were'} added to the script.</Banner> : null}
      {notice && <Banner kind="alert" lead="Cannot edit yet">{notice}</Banner>}
      {!sq.isLoading && scenes.length === 0 && !writing && (
        <EmptyState title="No script yet">
          {canEdit ? 'Write the first scene here. Each scene becomes a record the shot list, breakdown and schedule attach to.' : 'The admin or a writer will add scenes here.'}
        </EmptyState>
      )}
      {scenes.length > 0 && (
        <>
        {phone && sheetOpen && (
          <Dialog title={`Scenes ${active.length}`} sheet onClose={() => setSheetOpen(false)}>
            <div className="lb-scenebar-panel"><SceneNav {...navProps} collapsed={false} onToggle={() => undefined} showToggle={false} /></div>
          </Dialog>
        )}
        <div className="lb-paper" style={{ '--z': zoom.percent / 100 } as CSSProperties}>
          {find.q && shownCount === 0 && <p className="lb-caption" role="status">No scenes match “{find.q}”.</p>}
          {scenes.map((s, idx) => {
            if (find.q && editing !== s.id && !found(s, idx)) return null
            const num = s.display_number
            const numEl = <span className={'lb-sd-num' + (num === null ? ' is-draft' : '')} title={num === null ? 'Not numbered until the script is locked' : `Scene ${num}`}>{num ?? idx + 1}</span>
            if (s.status === 'omitted') {
              return (
                <div key={s.id} className="lb-sd lb-sd--omitted" id={`scene-${s.id}`}>
                  <div className="lb-sd-head">{numEl}<span className="lb-sp-h">{s.heading ? <Mark text={s.heading} query={find.q} /> : 'Scene'} <span className="lb-sd-omit">Omitted</span></span></div>
                </div>
              )
            }
            const t = texts.data?.get(s.id)
            const can = readable(s.id)
            const lk = locks.data?.get(s.id)
            const someoneElse = lk && lk.holder !== b.me.account_id
            return (
              <div key={s.id} className="lb-sd" id={`scene-${s.id}`}>
                <header className="lb-sd-head">
                  {numEl}
                  <h2 className="lb-sp-h">{s.heading ? <Mark text={s.heading} query={find.q} /> : <span className="lb-muted">No heading yet</span>}</h2>
                  <span className="lb-sd-tools">
                    {s.revised_in ? <span className="lb-revtag" style={{ '--rev': revisionColour(s.revised_in) } as CSSProperties} title="Changed after the lock. Check what depends on this scene.">{revisionLabel(s.revised_in)} revision</span> : null}
                    {someoneElse && <span className="lb-sd-note"><Icon name="pencil" /> Being edited by {nameOf(lk.holder)}</span>}
                    {canEdit && can && !someoneElse && !writing && !editing && <button className="lb-btn lb-btn--sm" onClick={() => startEdit(s)}>Edit</button>}
                  </span>
                </header>
                {can ? (
                  t && t.elements.length ? <Screenplay elements={t.elements} query={find.q} /> : <p className="lb-caption lb-sd-body">{texts.isLoading ? 'Loading' : 'No text yet.'}</p>
                ) : (
                  <p className="lb-sd-body lb-rolock"><Icon name="lock" /><span className="lb-sr">This scene's text is not shared with you.</span></p>
                )}
                <div className="lb-sd-end">
                  {canEdit && !writing && !editing && (
                    <button className="lb-btn lb-btn--sm lb-btn--quiet" onClick={() => startWriting(s.id)}><Icon name="plus" /> Write a scene after {s.display_number ?? 'this one'}</button>
                  )}
                </div>
              </div>
            )
          })}
        </div>
        </>
      )}
      </div>
      </div>
      {(editing || writing) && (
        <ScriptEditor key={editing ?? `new-${writing?.after ?? 'end'}`} scene={editing ? scenes.find((x) => x.id === editing) ?? null : null} after={writing?.after ?? null}
          scenes={scenes} locked={locked} revisionNo={b.project.revision_no} pid={pid} initial={initialFor} zoom={zoom} onDone={done} />
      )}
      {detailsOpen && <ScriptDetails pid={pid} canEdit={canEditBreakdown(b)} onClose={() => setDetailsOpen(false)} />}
      {runtimeDlg && (
        <Dialog title="Target runtime" onClose={() => setRuntimeDlg(false)}>
          <p>How long the finished film should run, for example 12 minutes. It is kept in the Project bible and shown here next to the page estimate.</p>
          <div className="lb-field"><label htmlFor="rt-in">Target runtime</label><input id="rt-in" className="lb-input" maxLength={60} value={runtimeDraft} onChange={(e) => setRuntimeDraft(e.target.value)} placeholder="12 minutes" /></div>
          {runtimeAct.error && <p className="lb-error" role="alert">{runtimeAct.error}</p>}
          <div className="lb-actions"><button className="lb-btn" onClick={() => setRuntimeDlg(false)}>Cancel</button><button className="lb-btn lb-btn--primary" disabled={runtimeAct.busy} onClick={saveRuntime}>{runtimeAct.busy ? 'Saving' : 'Save'}</button></div>
        </Dialog>
      )}
      {lockDialog && (
        <Dialog title={locked ? 'Unlock the script?' : 'Lock the script?'} onClose={() => setLockDialog(false)} badge={<Badge kind={locked ? 'conflict' : 'locked'}>{locked ? 'Numbers can be fixed again' : 'Numbers freeze'}</Badge>}>
          {locked
            ? <p>Existing numbers stay as they are, but you can fix one by hand, and scenes you add or remove while unlocked are not numbered until you lock again. Anything built on the numbers may need checking.</p>
            : <p>Every scene is numbered now, 1, 2, 3 in script order, and the numbers freeze. A scene added later gets a letter between two scenes (42A) or the next whole number at the end. A cut scene stays in the list as omitted.</p>}
          {navAct.error && <p className="lb-error" role="alert">{navAct.error}</p>}
          <div className="lb-actions">
            <button className="lb-btn" onClick={() => setLockDialog(false)}>Cancel</button>
            <button className={'lb-btn ' + (locked ? 'lb-btn--danger' : 'lb-btn--primary')} disabled={navAct.busy} onClick={toggleLock}>{locked ? 'Unlock script' : 'Lock script'}</button>
          </div>
        </Dialog>
      )}
      {exportOpen && (
        <Dialog title="Download the script" onClose={() => setExportOpen(false)}>
          <p>The file has the scenes you can read{locked ? ', with scene numbers' : ', without numbers because the script is not locked'}. {locked ? `Lines changed after the lock carry an asterisk in the margin in the PDF, and the page header names the ${revisionLabel(b.project.revision_no)} revision.` : ''}</p>
          <div className="lb-stack">
            <button className="lb-btn" disabled={exporting !== null} onClick={() => runExport('pdf')}>{exporting === 'pdf' ? 'Making the PDF' : 'PDF in screenplay layout'}</button>
            <button className="lb-btn" disabled={exporting !== null} onClick={() => runExport('fdx')}>Final Draft file (.fdx)</button>
            <button className="lb-btn" disabled={exporting !== null} onClick={() => runExport('fountain')}>Fountain text (.fountain)</button>
          </div>
          {exportError && <p className="lb-error" role="alert">{exportError}</p>}
        </Dialog>
      )}
      {nextRevDialog && (
        <Dialog title="Start the next revision?" onClose={() => setNextRevDialog(false)}>
          <p>Changes saved from now on are marked in the {revisionLabel(b.project.revision_no + 1)} revision. Marks from the {revisionLabel(b.project.revision_no)} revision stay where they are. Do this when a round of changes has been issued to the crew.</p>
          {revAct.error && <p className="lb-error" role="alert">{revAct.error}</p>}
          <div className="lb-actions">
            <button className="lb-btn" onClick={() => setNextRevDialog(false)}>Cancel</button>
            <button className="lb-btn lb-btn--primary" disabled={revAct.busy} onClick={startNextRevision}>Start {revisionLabel(b.project.revision_no + 1)} revision</button>
          </div>
        </Dialog>
      )}
    </>
  )
}
