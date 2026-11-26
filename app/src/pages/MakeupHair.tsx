import { useMemo, useRef, useState } from 'react'
import { Link, useOutletContext, useSearchParams } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { navState, type Ctx } from '../components/ProjectLayout'
import { Dialog, EmptyState, Icon, SwipeRow, rowOpen } from '../components/ui'
import { ScenePicker } from '../components/ScenePicker'
import { PageHeader } from '../components/PageHeader'
import { PersonPhoto } from '../components/PersonPhoto'
import { PhotoOverlay } from '../components/PhotoOverlay'
import { useReportDownload } from '../components/ReportButton'
import { canDownload } from '../lib/downloads'
import { friendlyError } from '../lib/errors'
import { useCastCrew, usePeopleUrls } from '../lib/castcrew'
import {
  EMPTY_LOOKS, canEditLooksFor, defaultLookTeam, lookPersonIds, lookSceneIds, minutesText, removeLookFiles, removeLookFolder, teamsIEditLooks,
  uploadLookPicture, useLookUrls, useMakeupHair, type Look, type LooksData,
} from '../lib/makeupHair'
import { isOwnerOrAdmin, useScenes } from '../lib/project'
import { sceneChoices, scenesText } from '../lib/props'
import { buildReportPdf, fileSafe } from '../lib/reportPdf'
import { makeupHairReport } from '../lib/reports'
import { SECTIONS } from '../lib/sections'
import { ImageProblem, compressImage } from '../lib/storyboard'
import { supabase } from '../lib/supabase'

const errText = (e: unknown) => (e instanceof Error && !('code' in e) ? e.message : friendlyError(e))
type Tab = 'details' | 'cast' | 'scenes' | 'pictures'
interface Person { id: string; name: string; character: string }

function PicturesTab({ look, data, canEdit, pid, refresh }: { look: Look; data: LooksData; canEdit: boolean; pid: string; refresh: () => void }) {
  const pics = data.pictures.get(look.id) ?? []
  const urls = useLookUrls(pics.map((p) => p.path))
  const [working, setWorking] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [over, setOver] = useState<{ src: string; alt: string } | null>(null)
  const input = useRef<HTMLInputElement>(null)

  async function add(files: FileList | null) {
    if (!files?.length) return
    setError(null)
    for (const file of Array.from(files)) {
      let path: string | null = null
      try {
        setWorking('Compressing the picture')
        const { blob } = await compressImage(file)
        setWorking('Uploading')
        path = await uploadLookPicture(pid, look.id, blob)
        const { error: e } = await supabase.from('makeup_hair_pictures').insert({ look_id: look.id, project_id: pid, path, bytes: blob.size, position: pics.length + 1 })
        if (e) throw e
        path = null
      } catch (e) {
        if (path) void removeLookFiles([path])
        setError(e instanceof ImageProblem ? e.message : errText(e))
        break
      }
    }
    setWorking(null); if (input.current) input.current.value = ''; refresh()
  }
  async function caption(id: string, text: string) {
    const { error: e } = await supabase.from('makeup_hair_pictures').update({ caption: text.trim() }).eq('id', id)
    if (e) setError(errText(e)); else refresh()
  }
  async function drop(id: string, path: string) {
    const { error: e } = await supabase.from('makeup_hair_pictures').delete().eq('id', id)
    if (e) { setError(errText(e)); return }
    void removeLookFiles([path]); refresh()
  }
  return (
    <div className="lb-stack">
      {pics.length === 0 && <p className="lb-caption">No pictures yet.{canEdit ? ' Add some from the camera or the photo library.' : ''}</p>}
      <div className="lb-photos">
        {pics.map((p) => {
          const url = urls.data?.get(p.path)
          return (
            <div key={p.id} className="lb-photocard">
              <button type="button" className="lb-photobtn" aria-label={`Open picture${p.caption ? ': ' + p.caption : ''}`} disabled={!url} onClick={() => url && setOver({ src: url, alt: p.caption || look.name })}>
                {url ? <img src={url} alt={p.caption || `Picture of ${look.name}`} loading="lazy" style={{ width: '100%', borderRadius: 'var(--radius-md)' }} /> : <span className="lb-caption">Loading</span>}
              </button>
              {canEdit
                ? <input className="lb-input" style={{ minHeight: 36 }} defaultValue={p.caption} maxLength={200} placeholder="Caption" aria-label="Caption" onBlur={(e) => { if (e.target.value.trim() !== p.caption) void caption(p.id, e.target.value) }} />
                : p.caption && <span className="lb-caption">{p.caption}</span>}
              {canEdit && <button type="button" className="lb-btn lb-btn--sm lb-btn--quiet" onClick={() => void drop(p.id, p.path)}>Remove</button>}
            </div>
          )
        })}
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

/** Pictures chosen while the look is still new: kept in the browser and uploaded when Add is pressed. */
interface Staged { blob: Blob; url: string }
function StagedPictures({ staged, setStaged, disabled }: { staged: Staged[]; setStaged: (s: Staged[]) => void; disabled: boolean }) {
  const [working, setWorking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const input = useRef<HTMLInputElement>(null)
  async function add(files: FileList | null) {
    if (!files?.length) return
    setError(null); setWorking(true)
    const next = [...staged]
    try {
      for (const file of Array.from(files)) { const { blob } = await compressImage(file); next.push({ blob, url: URL.createObjectURL(blob) }) }
    } catch (e) { setError(e instanceof ImageProblem ? e.message : errText(e)) }
    setStaged(next); setWorking(false); if (input.current) input.current.value = ''
  }
  return (
    <div className="lb-stack">
      <p className="lb-caption">{staged.length === 0 ? 'No pictures yet. Add some now; they are saved when you press Add.' : `${staged.length} ${staged.length === 1 ? 'picture' : 'pictures'} will be saved when you press Add.`}</p>
      <div className="lb-photos">
        {staged.map((s, i) => (
          <div key={s.url} className="lb-photocard">
            <img src={s.url} alt={`New picture ${i + 1}`} style={{ width: '100%', borderRadius: 'var(--radius-md)' }} />
            <button type="button" className="lb-btn lb-btn--sm lb-btn--quiet" disabled={disabled} onClick={() => { URL.revokeObjectURL(s.url); setStaged(staged.filter((x) => x !== s)) }}>Remove</button>
          </div>
        ))}
      </div>
      <div className="lb-row">
        <input ref={input} type="file" accept="image/*" multiple hidden aria-label="Add pictures" onChange={(e) => void add(e.target.files)} />
        <button type="button" className="lb-btn" disabled={disabled || working} onClick={() => input.current?.click()}>{working ? 'Compressing the picture' : 'Add pictures'}</button>
      </div>
      {error && <p className="lb-error" role="alert">{error}</p>}
    </div>
  )
}

function LookDialog({ pid, look, data, people, sceneOptions, defaultTeam, onClose, onSaved }: {
  pid: string; look: Look | null; data: LooksData; people: Person[]; sceneOptions: { id: string; label: string }[]; defaultTeam: string; onClose: () => void; onSaved: () => void
}) {
  const { b } = useOutletContext<Ctx>()
  const mine = teamsIEditLooks(b)
  const editable = look ? canEditLooksFor(b, look.team_id) : mine.length > 0
  const [tab, setTab] = useState<Tab>('details')
  const [name, setName] = useState(look?.name ?? '')
  const [description, setDescription] = useState(look?.description ?? '')
  const [notes, setNotes] = useState(look?.notes ?? '')
  const [minutes, setMinutes] = useState(look?.minutes != null ? String(look.minutes) : '')
  const originalPeople = useMemo(() => (look ? lookPersonIds(data, look.id) : []), [look, data])
  const originalScenes = useMemo(() => (look ? lookSceneIds(data, look.id) : []), [look, data])
  const [pickedPeople, setPickedPeople] = useState<Set<string>>(new Set(originalPeople))
  const [pickedScenes, setPickedScenes] = useState<Set<string>>(new Set(originalScenes))
  const [allScenes, setAllScenes] = useState(look?.all_scenes ?? false)
  const [teamId] = useState(look?.team_id ?? defaultTeam)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirm, setConfirm] = useState(false)
  const [staged, setStaged] = useState<Staged[]>([])
  const dis = !editable || busy
  const known = new Set(people.map((p) => p.id))
  const stale = originalPeople.filter((id) => !known.has(id)).length   // linked people this person cannot list

  async function save() {
    const m = minutes.trim() === '' ? null : Number(minutes)
    if (!name.trim()) { setError('Enter a name for the look.'); setTab('details'); return }
    if (m !== null && (!Number.isInteger(m) || m < 0 || m > 600)) { setError('The time must be a whole number of minutes, from 0 to 600.'); setTab('details'); return }
    setBusy(true); setError(null)
    try {
      const body = { name: name.trim(), description: description.trim(), notes, minutes: m, all_scenes: allScenes }
      let id = look?.id
      if (look) {
        const { data: rows, error: e } = await supabase.from('makeup_hair_looks').update(body).eq('id', look.id).eq('updated_at', look.updated_at).select('id')
        if (e) throw e
        if (!rows?.length) throw new Error('Someone saved this look while you were editing it. Close it and open it again.')
      } else {
        const { data: row, error: e } = await supabase.from('makeup_hair_looks').insert({ project_id: pid, team_id: teamId, ...body }).select('id').single()
        if (e) throw e
        id = row.id as string
      }
      if (id) {
        const diff = async (table: string, col: string, before: string[], now: Set<string>) => {
          const add = [...now].filter((x) => !before.includes(x)), drop = before.filter((x) => !now.has(x) && (col !== 'person_id' || known.has(x)))
          if (drop.length) { const { error: e } = await supabase.from(table).delete().eq('look_id', id).in(col, drop); if (e) throw e }
          if (add.length) { const { error: e } = await supabase.from(table).insert(add.map((v) => ({ look_id: id, [col]: v, project_id: pid }))); if (e) throw e }
        }
        await diff('makeup_hair_look_people', 'person_id', originalPeople, pickedPeople)
        await diff('makeup_hair_look_scenes', 'scene_id', originalScenes, pickedScenes)
        // pictures chosen before the look existed
        let failed = 0, why = ''
        for (const [i, s] of staged.entries()) {
          let path: string | null = null
          try {
            path = await uploadLookPicture(pid, id, s.blob)
            const { error: e } = await supabase.from('makeup_hair_pictures').insert({ look_id: id, project_id: pid, path, bytes: s.blob.size, position: i + 1 })
            if (e) throw e
          } catch (e) { failed++; if (!why) why = errText(e); if (path) void removeLookFiles([path]) }
        }
        staged.forEach((s) => URL.revokeObjectURL(s.url))
        // the look exists now, so close instead of leaving "Add" to create it a second time
        if (failed > 0) window.alert(`The look was saved, but ${failed} ${failed === 1 ? 'picture' : 'pictures'} could not be added: ${why} Open the look and add ${failed === 1 ? 'it' : 'them'} again.`)
      }
      onSaved(); onClose()
    } catch (e) { setError(errText(e)) } finally { setBusy(false) }
  }
  async function remove() {
    if (!look) return
    setBusy(true); setError(null)
    try {
      const paths = (data.pictures.get(look.id) ?? []).map((p) => p.path)
      const { data: rows, error: e } = await supabase.from('makeup_hair_looks').delete().eq('id', look.id).select('id')
      if (e) throw e
      if (!rows?.length) throw new Error('You do not have permission to do that.')
      void removeLookFiles(paths)
      onSaved(); onClose()
    } catch (e) { setError(errText(e)) } finally { setBusy(false) }
  }
  const field = (id: string, text: string, node: React.ReactNode, hint?: string) => <div className="lb-field"><label htmlFor={id}>{text}</label>{node}{hint && <span className="lb-caption">{hint}</span>}</div>
  const tabs: [Tab, string][] = [['details', 'Details'], ['cast', 'Cast'], ['scenes', 'Scenes'], ['pictures', 'Pictures']]

  return (
    <Dialog bare wide fixed title={look ? 'Edit look' : 'New look'} onClose={onClose}>
      <h2 className="lb-heading" style={{ margin: 0 }}>{look ? look.name : 'Add a look'}</h2>
      <div className="lb-seg lb-tabs" role="group" aria-label="Parts of this look">
        {tabs.map(([k, l]) => <button key={k} type="button" aria-pressed={tab === k} aria-current={tab === k ? 'true' : undefined} onClick={() => setTab(k)}>{l}</button>)}
      </div>
      {tab === 'details' && (
        <>
          <div className="lb-shotgrid">
            {field('mh-name', 'Look', <input id="mh-name" className="lb-input" autoFocus={!look} value={name} maxLength={120} disabled={dis} onChange={(e) => setName(e.target.value)} />, 'For example: Maya, day 1 natural.')}
            {field('mh-min', 'Time needed (minutes)', <input id="mh-min" type="number" inputMode="numeric" min={0} max={600} className="lb-input" value={minutes} disabled={dis} onChange={(e) => setMinutes(e.target.value)} />, 'Optional. Shown on the call sheet.')}
          </div>
          {field('mh-desc', 'Description', <textarea id="mh-desc" className="lb-input lb-textarea" rows={4} maxLength={1500} value={description} disabled={dis} onChange={(e) => setDescription(e.target.value)} />, 'Hair, makeup, effects and products.')}
          {field('mh-notes', 'Notes', <textarea id="mh-notes" className="lb-input lb-textarea" rows={3} maxLength={3000} value={notes} disabled={dis} onChange={(e) => setNotes(e.target.value)} />)}
        </>
      )}
      {tab === 'cast' && (
        <div className="lb-field">
          <span className="lb-label">Cast</span>
          {people.length === 0 ? <span className="lb-caption">There is no cast to pick yet. Add actors in Cast and crew.</span> : (
            <div className="lb-checks" role="group" aria-label="Cast">
              {people.map((p) => (
                <label key={p.id} className="lb-check">
                  <input type="checkbox" checked={pickedPeople.has(p.id)} disabled={dis}
                    onChange={(e) => { const n = new Set(pickedPeople); if (e.target.checked) n.add(p.id); else n.delete(p.id); setPickedPeople(n) }} />
                  <span>{p.name || 'Not named'}{p.character ? <span className="lb-caption"> as {p.character}</span> : null}</span>
                </label>
              ))}
            </div>
          )}
          <span className="lb-caption">{pickedPeople.size === 0 ? 'No actor picked: the look is shown for any actor in its scenes.' : `${pickedPeople.size} picked.`}{stale > 0 ? ` ${stale} more ${stale === 1 ? 'person is' : 'people are'} linked and not listed to you.` : ''}</span>
        </div>
      )}
      {tab === 'scenes' && (
        <ScenePicker options={sceneOptions} picked={pickedScenes} allScenes={allScenes} disabled={dis} onChange={(p, all) => { setPickedScenes(p); setAllScenes(all) }}
          allHint="every scene in the script, including scenes added later" emptyText="The script has no scenes yet." />
      )}
      {tab === 'pictures' && (look ? <PicturesTab look={look} data={data} canEdit={editable} pid={pid} refresh={onSaved} /> : <StagedPictures staged={staged} setStaged={setStaged} disabled={dis} />)}
      {look && <p className="lb-caption">Last edited {new Date(look.updated_at).toLocaleString()}.</p>}
      {error && <p className="lb-error" role="alert">{error}</p>}
      <div className="lb-actions" style={{ justifyContent: 'space-between' }}>
        <span className="lb-row">{look && editable && <button className="lb-btn lb-btn--danger" disabled={busy} onClick={() => (confirm ? void remove() : setConfirm(true))}>{confirm ? 'Really delete this look' : 'Delete'}</button>}</span>
        <span className="lb-row"><button className="lb-btn" onClick={onClose}>Close</button>{editable && (tab !== 'pictures' || !look) && <button className="lb-btn lb-btn--primary" disabled={busy} onClick={save}>{busy ? 'Saving' : look ? 'Save' : 'Add'}</button>}</span>
      </div>
    </Dialog>
  )
}

/** Makeup and hair: one row per look. The Makeup and hair department owns it; Direction and Production read it. */
export default function MakeupHair() {
  const { b, pid } = useOutletContext<Ctx>()
  const qc = useQueryClient()
  const def = SECTIONS.find((s) => s.path === 'makeup-hair')!
  const st = navState(b, def)
  const q = useMakeupHair(pid, !st.locked)
  const scenesQ = useScenes(pid)
  const crewQ = useCastCrew(pid, false)
  const mine = teamsIEditLooks(b)
  const [sp, setSp] = useSearchParams()
  const [open, setOpen] = useState<{ id: string | null } | null>(() => { const id = sp.get('look'); return id ? { id } : null })
  const [actor, setActor] = useState('')
  const data = q.data ?? EMPTY_LOOKS
  const refresh = () => { void qc.invalidateQueries({ queryKey: ['makeup-hair', pid] }) }
  const sceneOptions = useMemo(() => sceneChoices(scenesQ.data ?? []), [scenesQ.data])
  const crew = crewQ.data?.rows ?? []
  const cast = useMemo<Person[]>(() => crew.filter((r) => r.kind === 'cast').map((r) => ({ id: r.id, name: r.name, character: r.character })), [crew])
  const byId = useMemo(() => new Map(crew.map((r) => [r.id, r])), [crew])
  const pics = [...data.looks].map((l) => data.pictures.get(l.id)?.[0]?.path).filter((x): x is string => Boolean(x))
  const lookUrls = useLookUrls(pics)
  const peoplePaths = crew.filter((r) => r.picture_path).map((r) => r.picture_path as string)
  const peopleUrls = usePeopleUrls(peoplePaths)
  const shown = data.looks.filter((l) => !actor || lookPersonIds(data, l.id).includes(actor))
  const castShown = cast.filter((c) => data.looks.some((l) => lookPersonIds(data, l.id).includes(c.id)))
  const pdf = useReportDownload(`${fileSafe(b.project.name)}-makeup-and-hair`,
    (size) => buildReportPdf(makeupHairReport({ project: b.project.name, size, data, people: crew, scenes: scenesQ.data ?? [] })))
  const openLook = open?.id ? data.looks.find((l) => l.id === open.id) ?? null : null
  const close = () => { setOpen(null); if (sp.has('look')) { const n = new URLSearchParams(sp); n.delete('look'); setSp(n, { replace: true }) } }

  if (st.locked) {
    return (
      <>
        <PageHeader title="Makeup and hair" />
        <EmptyState title="Makeup and hair is not open to your team" action={isOwnerOrAdmin(b) ? <Link className="lb-btn" to="../team">Open Team and access</Link> : undefined}>Makeup and hair belongs to the Makeup and hair department. Direction and Production can read it too.</EmptyState>
      </>
    )
  }
  return (
    <>
      <PageHeader title="Makeup and hair"
        info={<span><b>{data.looks.length}</b> {data.looks.length === 1 ? 'look' : 'looks'}</span>}
        quick={castShown.length > 0 ? (
          <select className="lb-input" aria-label="Show looks for" value={actor} style={{ maxWidth: 240 }} onChange={(e) => setActor(e.target.value)}>
            <option value="">All actors</option>
            {castShown.map((c) => <option key={c.id} value={c.id}>{c.name || 'Not named'}</option>)}
          </select>
        ) : undefined}
        menu={[
          { label: 'Add look', icon: 'plus', hidden: mine.length === 0, onClick: () => setOpen({ id: null }) },
          { label: 'Download makeup and hair PDF', icon: 'download', hidden: data.looks.length === 0 || !canDownload(b, 'makeup'), onClick: () => void pdf.go() },
        ]} />
      {pdf.error && <p className="lb-error" role="alert">{pdf.error}</p>}
      {q.isLoading ? <p className="lb-caption" role="status">Loading</p> : data.looks.length === 0 ? (
        <EmptyState title="No looks yet">{mine.length > 0 ? 'Add a look, attach pictures, and pick the cast and the scenes it is for.' : 'Makeup and hair adds the looks here.'}</EmptyState>
      ) : shown.length === 0 ? (
        <EmptyState title="No looks for this actor">Pick another actor, or All actors.</EmptyState>
      ) : (
        <div className="lb-sheet">
          <div className="lb-thead lb-lookrow lb-ithead"><span>Look</span><span>Cast</span><span>Scenes</span><span>Time</span><span className="lb-cclock" /></div>
          {shown.map((l) => {
            const editable = canEditLooksFor(b, l.team_id)
            const first = data.pictures.get(l.id)?.[0]
            const thumb = first ? lookUrls.data?.get(first.path) : undefined
            const actors = lookPersonIds(data, l.id).map((id) => byId.get(id)).filter((r): r is NonNullable<typeof r> => Boolean(r))
            return (
              <SwipeRow key={l.id} label={l.name} canDelete={editable} confirmText="The look and its pictures are removed. This cannot be undone."
                onDelete={async () => {
                  const paths = (data.pictures.get(l.id) ?? []).map((p) => p.path)
                  const { data: rows, error: e } = await supabase.from('makeup_hair_looks').delete().eq('id', l.id).select('id')
                  if (e) throw new Error(errText(e)); if (!rows?.length) throw new Error('You do not have permission to do that.')
                  void removeLookFiles(paths); void removeLookFolder(`${pid}/${l.id}`).catch(() => undefined); refresh()
                }}>
                <div className="lb-lookrow lb-ccitem is-click" style={{ paddingTop: 6, paddingBottom: 6 }} {...rowOpen(() => setOpen({ id: l.id }))}>
                  <span className="lb-lookname">
                    {thumb ? <img className="lb-lookthumb" src={thumb} alt="" loading="lazy" /> : <span className="lb-lookthumb" aria-hidden="true" />}
                    <span style={{ minWidth: 0 }}>
                      <button className="lb-shotdesc" onClick={() => setOpen({ id: l.id })} aria-label={`Open ${l.name}`}>{l.name}</button>
                      {l.description && <span className="lb-lookdesc" style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{l.description}</span>}
                    </span>
                  </span>
                  <span className="lb-shotcell lb-lookcast">
                    {actors.length === 0 ? <span className="lb-muted">Any actor</span> : actors.map((r) => (
                      <span key={r.id} style={{ display: 'inline-flex', alignItems: 'center' }}><PersonPhoto name={r.name} size={24} src={r.picture_path ? peopleUrls.data?.get(r.picture_path) : undefined} />{r.name || 'Not named'}</span>
                    ))}
                  </span>
                  <span className="lb-shotcell">{scenesText(l.all_scenes, data.scenes.get(l.id) ?? []) || <span className="lb-muted lb-dash">–</span>}</span>
                  <span className="lb-shotcell">{minutesText(l.minutes) || <span className="lb-muted lb-dash">–</span>}</span>
                  <span className="lb-cclock">{!editable && <span className="lb-rolock" title="Read only"><Icon name="lock" /><span className="lb-sr">Read only</span></span>}</span>
                </div>
              </SwipeRow>
            )
          })}
        </div>
      )}
      {open && (open.id === null || openLook) && (
        <LookDialog key={open.id ?? 'new'} pid={pid} look={openLook} data={data} people={cast} sceneOptions={sceneOptions}
          defaultTeam={defaultLookTeam(mine)} onClose={close} onSaved={refresh} />
      )}
    </>
  )
}
