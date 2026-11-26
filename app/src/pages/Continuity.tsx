import { useMemo, useRef, useState } from 'react'
import { Link, useOutletContext, useSearchParams } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { navState, type Ctx } from '../components/ProjectLayout'
import { Dialog, EmptyState, Icon, SwipeRow, rowOpen } from '../components/ui'
import { ScenePicker } from '../components/ScenePicker'
import { PageHeader } from '../components/PageHeader'
import { PhotoOverlay } from '../components/PhotoOverlay'
import { friendlyError } from '../lib/errors'
import {
  EMPTY_CONTINUITY, canEditEntryFor, defaultEntryTeam, entriesForScene, removeContFiles, removeContFolder, teamName, teamsIEditContinuity,
  uploadContImage, useContUrls, useContinuity, type ContEntry, type ContinuityData,
} from '../lib/continuity'
import { isOwnerOrAdmin, useScenes } from '../lib/project'
import { sceneChoices, scenesText } from '../lib/props'
import { SECTIONS } from '../lib/sections'
import { ImageProblem, compressImage } from '../lib/storyboard'
import { supabase } from '../lib/supabase'

const errText = (e: unknown) => (e instanceof Error && !('code' in e) ? e.message : friendlyError(e))
interface Staged { blob: Blob; url: string }

/** The pictures of an entry. A saved entry adds and removes at once; a new one keeps them in the browser until Add is pressed. */
function Pictures({ pid, entry, data, canEdit, staged, setStaged, refresh }: {
  pid: string; entry: ContEntry | null; data: ContinuityData; canEdit: boolean; staged: Staged[]; setStaged: (s: Staged[]) => void; refresh: () => void
}) {
  const saved = entry ? data.images.get(entry.id) ?? [] : []
  const urls = useContUrls(saved.map((p) => p.path))
  const [working, setWorking] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [over, setOver] = useState<{ src: string; alt: string } | null>(null)
  const input = useRef<HTMLInputElement>(null)

  async function add(files: FileList | null) {
    if (!files?.length) return
    setError(null)
    if (!entry) {
      setWorking('Compressing the picture')
      const next = [...staged]
      try { for (const file of Array.from(files)) { const { blob } = await compressImage(file); next.push({ blob, url: URL.createObjectURL(blob) }) } }
      catch (e) { setError(e instanceof ImageProblem ? e.message : errText(e)) }
      setStaged(next); setWorking(null); if (input.current) input.current.value = ''
      return
    }
    for (const file of Array.from(files)) {
      let path: string | null = null
      try {
        setWorking('Compressing the picture')
        const { blob } = await compressImage(file)
        setWorking('Uploading')
        path = await uploadContImage(pid, entry.id, blob)
        const { error: e } = await supabase.from('continuity_images').insert({ entry_id: entry.id, project_id: pid, path, bytes: blob.size, position: saved.length + 1 })
        if (e) throw e
        path = null
      } catch (e) {
        if (path) void removeContFiles([path])
        setError(e instanceof ImageProblem ? e.message : errText(e))
        break
      }
    }
    setWorking(null); if (input.current) input.current.value = ''; refresh()
  }
  async function caption(id: string, text: string) {
    const { error: e } = await supabase.from('continuity_images').update({ caption: text.trim() }).eq('id', id)
    if (e) setError(errText(e)); else refresh()
  }
  async function drop(id: string, path: string) {
    const { error: e } = await supabase.from('continuity_images').delete().eq('id', id)
    if (e) { setError(errText(e)); return }
    void removeContFiles([path]); refresh()
  }
  const count = saved.length + staged.length
  return (
    <div className="lb-field">
      <span className="lb-label">Pictures</span>
      {count === 0 && <span className="lb-caption">{entry ? 'No pictures yet.' : 'Add one or more pictures. They are saved when you press Add.'}</span>}
      <div className="lb-photos">
        {saved.map((p) => {
          const url = urls.data?.get(p.path)
          return (
            <div key={p.id} className="lb-photocard">
              <button type="button" className="lb-photobtn" aria-label={`Open picture${p.caption ? ': ' + p.caption : ''}`} disabled={!url} onClick={() => url && setOver({ src: url, alt: p.caption || entry?.title || 'Continuity picture' })}>
                {url ? <img src={url} alt={p.caption || 'Continuity picture'} loading="lazy" style={{ width: '100%', borderRadius: 'var(--radius-md)' }} /> : <span className="lb-caption">Loading</span>}
              </button>
              {canEdit
                ? <input className="lb-input" style={{ minHeight: 36 }} defaultValue={p.caption} maxLength={200} placeholder="Caption" aria-label="Caption" onBlur={(e) => { if (e.target.value.trim() !== p.caption) void caption(p.id, e.target.value) }} />
                : p.caption && <span className="lb-caption">{p.caption}</span>}
              {canEdit && <button type="button" className="lb-btn lb-btn--sm lb-btn--quiet" onClick={() => void drop(p.id, p.path)}>Remove</button>}
            </div>
          )
        })}
        {staged.map((s, i) => (
          <div key={s.url} className="lb-photocard">
            <img src={s.url} alt={`New picture ${i + 1}`} style={{ width: '100%', borderRadius: 'var(--radius-md)' }} />
            <button type="button" className="lb-btn lb-btn--sm lb-btn--quiet" onClick={() => { URL.revokeObjectURL(s.url); setStaged(staged.filter((x) => x !== s)) }}>Remove</button>
          </div>
        ))}
      </div>
      {canEdit && (
        <div className="lb-row">
          <input ref={input} type="file" accept="image/*" multiple hidden aria-label="Add pictures" onChange={(e) => void add(e.target.files)} />
          <button type="button" className="lb-btn" disabled={Boolean(working)} onClick={() => input.current?.click()}>{working ?? 'Add pictures'}</button>
        </div>
      )}
      {error && <p className="lb-error" role="alert">{error}</p>}
      {over && <PhotoOverlay src={over.src} alt={over.alt} onClose={() => setOver(null)} />}
    </div>
  )
}

function EntryDialog({ pid, entry, data, sceneOptions, onClose, onSaved }: {
  pid: string; entry: ContEntry | null; data: ContinuityData; sceneOptions: { id: string; label: string }[]; onClose: () => void; onSaved: () => void
}) {
  const { b } = useOutletContext<Ctx>()
  const mine = teamsIEditContinuity(b)
  const editable = entry ? canEditEntryFor(b, entry.team_id) : mine.length > 0
  const original = useMemo(() => (entry ? data.scenes.get(entry.id) ?? [] : []), [entry, data])
  const [teamId, setTeamId] = useState(entry?.team_id ?? defaultEntryTeam(mine))
  const [title, setTitle] = useState(entry?.title ?? '')
  const [notes, setNotes] = useState(entry?.notes ?? '')
  const [picked, setPicked] = useState<Set<string>>(new Set(original))
  const [allScenes, setAllScenes] = useState(entry?.all_scenes ?? false)
  const [staged, setStaged] = useState<Staged[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirm, setConfirm] = useState(false)
  const dis = !editable || busy
  // the department list: the teams this person edits for; an entry already tagged with another department keeps it
  const teamChoices = entry && !mine.some((t) => t.id === entry.team_id) ? [...b.teams.filter((t) => t.id === entry.team_id), ...mine] : mine

  async function save() {
    if (!teamId) { setError('Pick a department.'); return }
    if (!entry && staged.length === 0) { setError('Add at least one picture.'); return }
    if (!allScenes && picked.size === 0) { setError('Pick at least one scene, or All scenes.'); return }
    setBusy(true); setError(null)
    try {
      const body = { title: title.trim(), notes, all_scenes: allScenes }
      let id = entry?.id
      if (entry) {
        const patch: Record<string, unknown> = { ...body }
        if (teamId !== entry.team_id) patch.team_id = teamId
        const { data: rows, error: e } = await supabase.from('continuity_entries').update(patch).eq('id', entry.id).eq('updated_at', entry.updated_at).select('id')
        if (e) throw e
        if (!rows?.length) throw new Error('Someone saved this entry while you were editing it. Close it and open it again.')
      } else {
        const { data: row, error: e } = await supabase.from('continuity_entries').insert({ project_id: pid, team_id: teamId, ...body }).select('id').single()
        if (e) throw e
        id = row.id as string
      }
      if (id) {
        const add = [...picked].filter((s) => !original.includes(s)), drop = original.filter((s) => !picked.has(s))
        if (drop.length) { const { error: e } = await supabase.from('continuity_entry_scenes').delete().eq('entry_id', id).in('scene_id', drop); if (e) throw e }
        if (add.length) { const { error: e } = await supabase.from('continuity_entry_scenes').insert(add.map((scene_id) => ({ entry_id: id, scene_id, project_id: pid }))); if (e) throw e }
        let failed = 0, why = ''
        for (const [i, s] of staged.entries()) {
          let path: string | null = null
          try {
            path = await uploadContImage(pid, id, s.blob)
            const { error: e } = await supabase.from('continuity_images').insert({ entry_id: id, project_id: pid, path, bytes: s.blob.size, position: i + 1 })
            if (e) throw e
          } catch (e) { failed++; if (!why) why = errText(e); if (path) void removeContFiles([path]) }
        }
        staged.forEach((s) => URL.revokeObjectURL(s.url))
        // the entry exists now, so close instead of leaving Add to create it a second time
        if (failed > 0) window.alert(`The entry was saved, but ${failed} ${failed === 1 ? 'picture' : 'pictures'} could not be added: ${why} Open the entry and add ${failed === 1 ? 'it' : 'them'} again.`)
      }
      onSaved(); onClose()
    } catch (e) { setError(errText(e)) } finally { setBusy(false) }
  }
  async function remove() {
    if (!entry) return
    setBusy(true); setError(null)
    try {
      const paths = (data.images.get(entry.id) ?? []).map((p) => p.path)
      const { data: rows, error: e } = await supabase.from('continuity_entries').delete().eq('id', entry.id).select('id')
      if (e) throw e
      if (!rows?.length) throw new Error('You do not have permission to do that.')
      void removeContFiles(paths)
      onSaved(); onClose()
    } catch (e) { setError(errText(e)) } finally { setBusy(false) }
  }
  const field = (id: string, text: string, node: React.ReactNode, hint?: string) => <div className="lb-field"><label htmlFor={id}>{text}</label>{node}{hint && <span className="lb-caption">{hint}</span>}</div>

  return (
    <Dialog bare wide title={entry ? 'Continuity entry' : 'New continuity entry'} onClose={onClose}>
      <h2 className="lb-heading" style={{ margin: 0 }}>{entry ? entry.title || 'Continuity entry' : 'Add continuity'}</h2>
      <Pictures pid={pid} entry={entry} data={data} canEdit={editable} staged={staged} setStaged={setStaged} refresh={onSaved} />
      <div className="lb-shotgrid">
        {field('ct-team', 'Department', (
          <select id="ct-team" className="lb-input" value={teamId} disabled={dis || (Boolean(entry) && teamChoices.length < 2)} onChange={(e) => setTeamId(e.target.value)}>
            {teamChoices.length === 0 && <option value="">No department</option>}
            {teamChoices.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        ), 'The department this continuity is for.')}
        {field('ct-title', 'Title (optional)', <input id="ct-title" className="lb-input" value={title} maxLength={120} disabled={dis} onChange={(e) => setTitle(e.target.value)} />, 'For example: Maya, hair, left side.')}
      </div>
      <ScenePicker options={sceneOptions} picked={picked} allScenes={allScenes} disabled={dis} onChange={(p, all) => { setPicked(p); setAllScenes(all) }}
        allHint="every scene in the script, including scenes added later" emptyText="The script has no scenes yet." />
      {field('ct-notes', 'Notes', <textarea id="ct-notes" className="lb-input lb-textarea" rows={3} maxLength={3000} value={notes} disabled={dis} onChange={(e) => setNotes(e.target.value)} />)}
      {entry && <p className="lb-caption">Last edited {new Date(entry.updated_at).toLocaleString()}.</p>}
      {error && <p className="lb-error" role="alert">{error}</p>}
      <div className="lb-actions" style={{ justifyContent: 'space-between' }}>
        <span className="lb-row">{entry && editable && <button className="lb-btn lb-btn--danger" disabled={busy} onClick={() => (confirm ? void remove() : setConfirm(true))}>{confirm ? 'Really delete this entry' : 'Delete'}</button>}</span>
        <span className="lb-row"><button className="lb-btn" onClick={onClose}>Close</button>{editable && <button className="lb-btn lb-btn--primary" disabled={busy} onClick={save}>{busy ? 'Saving' : entry ? 'Save' : 'Add'}</button>}</span>
      </div>
    </Dialog>
  )
}

/** Continuity: pictures with a department and scenes, added by anyone who edits the section. Everyone on the project reads them. */
export default function Continuity() {
  const { b, pid } = useOutletContext<Ctx>()
  const qc = useQueryClient()
  const def = SECTIONS.find((s) => s.path === 'continuity')!
  const st = navState(b, def)
  const q = useContinuity(pid, !st.locked)
  const scenesQ = useScenes(pid)
  const mine = teamsIEditContinuity(b)
  const [sp, setSp] = useSearchParams()
  const [open, setOpen] = useState<{ id: string | null } | null>(() => { const id = sp.get('entry'); return id ? { id } : null })
  const [dept, setDept] = useState('')
  const [scene, setScene] = useState(() => sp.get('scene') ?? '')
  const data = q.data ?? EMPTY_CONTINUITY
  const refresh = () => { void qc.invalidateQueries({ queryKey: ['continuity', pid] }) }
  const sceneOptions = useMemo(() => sceneChoices(scenesQ.data ?? []), [scenesQ.data])
  const firstPaths = data.entries.map((e) => data.images.get(e.id)?.[0]?.path).filter((x): x is string => Boolean(x))
  const urls = useContUrls(firstPaths)
  const deptsUsed = [...new Set(data.entries.map((e) => e.team_id))]
  const shown = data.entries.filter((e) => (!dept || e.team_id === dept) && (!scene || entriesForScene(data, scene).some((x) => x.id === e.id)))
  const openEntry = open?.id ? data.entries.find((e) => e.id === open.id) ?? null : null
  const close = () => { setOpen(null); if (sp.has('entry')) { const n = new URLSearchParams(sp); n.delete('entry'); setSp(n, { replace: true }) } }

  if (st.locked) {
    return (
      <>
        <PageHeader title="Continuity" />
        <EmptyState title="Continuity is not open to your team" action={isOwnerOrAdmin(b) ? <Link className="lb-btn" to="../team">Open Team and access</Link> : undefined}>The admin can change this in Team and access.</EmptyState>
      </>
    )
  }
  return (
    <>
      <PageHeader title="Continuity"
        info={<span><b>{data.entries.length}</b> {data.entries.length === 1 ? 'entry' : 'entries'}</span>}
        quick={data.entries.length > 0 ? (
          <span className="lb-row" style={{ gap: 8 }}>
            <select className="lb-input" aria-label="Show department" value={dept} style={{ maxWidth: 200 }} onChange={(e) => setDept(e.target.value)}>
              <option value="">All departments</option>
              {deptsUsed.map((id) => <option key={id} value={id}>{teamName(b.teams, id)}</option>)}
            </select>
            <select className="lb-input" aria-label="Show scene" value={scene} style={{ maxWidth: 240 }} onChange={(e) => setScene(e.target.value)}>
              <option value="">All scenes</option>
              {sceneOptions.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
            </select>
          </span>
        ) : undefined}
        menu={[{ label: 'Add continuity', icon: 'plus', hidden: mine.length === 0, onClick: () => setOpen({ id: null }) }]} />
      {q.isLoading ? <p className="lb-caption" role="status">Loading</p> : data.entries.length === 0 ? (
        <EmptyState title="No continuity yet">{mine.length > 0 ? 'Add pictures so the next shot can match the last one. Pick the department and the scenes they belong to.' : 'Heads of department add continuity pictures here.'}</EmptyState>
      ) : shown.length === 0 ? (
        <EmptyState title="Nothing matches">Pick another department or scene, or All.</EmptyState>
      ) : (
        <div className="lb-sheet">
          <div className="lb-thead lb-lookrow lb-ithead"><span>Entry</span><span>Department</span><span>Scenes</span><span>Pictures</span><span className="lb-cclock" /></div>
          {shown.map((e) => {
            const editable = canEditEntryFor(b, e.team_id)
            const imgs = data.images.get(e.id) ?? []
            const thumb = imgs[0] ? urls.data?.get(imgs[0].path) : undefined
            const label = e.title || `${teamName(b.teams, e.team_id)} continuity`
            return (
              <SwipeRow key={e.id} label={label} canDelete={editable} confirmText="The entry and its pictures are removed. This cannot be undone."
                onDelete={async () => {
                  const paths = imgs.map((p) => p.path)
                  const { data: rows, error: er } = await supabase.from('continuity_entries').delete().eq('id', e.id).select('id')
                  if (er) throw new Error(errText(er)); if (!rows?.length) throw new Error('You do not have permission to do that.')
                  void removeContFiles(paths); void removeContFolder(`${pid}/${e.id}`).catch(() => undefined); refresh()
                }}>
                <div className="lb-lookrow lb-ccitem is-click" style={{ paddingTop: 6, paddingBottom: 6 }} {...rowOpen(() => setOpen({ id: e.id }))}>
                  <span className="lb-lookname">
                    {thumb ? <img className="lb-lookthumb" src={thumb} alt="" loading="lazy" /> : <span className="lb-lookthumb" aria-hidden="true" />}
                    <span style={{ minWidth: 0 }}>
                      <button className="lb-shotdesc" onClick={() => setOpen({ id: e.id })} aria-label={`Open ${label}`}>{label}</button>
                      {e.notes && <span className="lb-lookdesc" style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{e.notes}</span>}
                    </span>
                  </span>
                  <span className="lb-shotcell">{teamName(b.teams, e.team_id)}</span>
                  <span className="lb-shotcell">{scenesText(e.all_scenes, data.scenes.get(e.id) ?? []) || <span className="lb-muted lb-dash">–</span>}</span>
                  <span className="lb-shotcell">{imgs.length || <span className="lb-muted lb-dash">–</span>}</span>
                  <span className="lb-cclock">{!editable && <span className="lb-rolock" title="Read only"><Icon name="lock" /><span className="lb-sr">Read only</span></span>}</span>
                </div>
              </SwipeRow>
            )
          })}
        </div>
      )}
      {open && (open.id === null || openEntry) && (
        <EntryDialog key={open.id ?? 'new'} pid={pid} entry={openEntry} data={data} sceneOptions={sceneOptions} onClose={close} onSaved={refresh} />
      )}
    </>
  )
}
