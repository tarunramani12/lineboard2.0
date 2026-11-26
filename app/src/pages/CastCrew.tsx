import { useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useOutletContext, useParams } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { navState, type Ctx } from '../components/ProjectLayout'
import { Badge, Choice, EmptyState, Icon, SceneChip, SwipeRow, rowOpen, Dialog } from '../components/ui'
import { PersonPhoto } from '../components/PersonPhoto'
import { PhotoOverlay } from '../components/PhotoOverlay'

import {
  canEditCrewFor, canSeeContacts, displayName, isActingTeam, isFormer, removePersonPictures, teamsICanEditCrew, uploadPersonPicture, useCastCrew, usePeopleUrls,
  type CrewContact, type CrewKind, type CrewRow, type TeamRole,
} from '../lib/castcrew'
import { friendlyError } from '../lib/errors'
import { isOwnerOrAdmin, useScenes } from '../lib/project'
import { SECTIONS } from '../lib/sections'
import { useReportDownload } from '../components/ReportButton'
import { PageHeader } from '../components/PageHeader'
import { canDownload } from '../lib/downloads'
import { buildReportPdf, fileSafe } from '../lib/reportPdf'
import { castCrewReport } from '../lib/reports'
import { ImageProblem, compressImage } from '../lib/storyboard'
import { supabase } from '../lib/supabase'
import type { Team } from '../lib/types'

const errText = (e: unknown) => (e instanceof Error && !('code' in e) ? e.message : friendlyError(e))

interface DialogProps {
  row: CrewRow | null; contact: CrewContact | undefined; roles: TeamRole[]; sceneIds: string[]; startCast: boolean
  onClose: () => void; onSaved: () => void
}

function RowDialog({ row, contact, roles, sceneIds, startCast, onClose, onSaved }: DialogProps) {
  const { b, pid } = useOutletContext<Ctx>()
  const scenes = useScenes(pid).data ?? []
  const mine = teamsICanEditCrew(b)
  const acting = b.teams.find(isActingTeam)
  const seeContacts = canSeeContacts(b)
  const editable = row ? canEditCrewFor(b, row.team_id) : mine.length > 0
  const auto = Boolean(row?.auto)
  const admin = isOwnerOrAdmin(b)
  const [name, setName] = useState(row?.name ?? '')
  const [role, setRole] = useState(row?.role ?? '')
  const [character, setCharacter] = useState(row?.character ?? '')
  const [teamId, setTeamId] = useState(row?.team_id ?? (startCast ? (acting && mine.some((t) => t.id === acting.id) ? acting.id : '') : mine.length === 1 ? mine[0].id : ''))
  const [notes, setNotes] = useState(row?.notes ?? '')
  const [phone, setPhone] = useState(contact?.phone ?? '')
  const [email, setEmail] = useState(contact?.email ?? '')
  const [picked, setPicked] = useState<string[]>(sceneIds)
  const [allScenes, setAllScenes] = useState(row?.all_scenes ?? false)
  const [pickScene, setPickScene] = useState('')
  const [newDept, setNewDept] = useState<string | null>(null)
  const [newHead, setNewHead] = useState('')   // the role of the head of a department made here
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const former = row ? isFormer(row) : false
  // the picture: kept as a path in the people bucket; a new one is uploaded as soon as it is chosen and saved with the person
  const [picturePath, setPicturePath] = useState<string | null>(row?.picture_path ?? null)
  const [pictureBytes, setPictureBytes] = useState(row?.picture_bytes ?? 0)
  const [fresh, setFresh] = useState<string[]>([])            // pictures uploaded in this dialog, removed again if not kept
  const [preview, setPreview] = useState<string | null>(null)
  const [shown, setShown] = useState(false)
  const saved = usePeopleUrls(row?.picture_path ? [row.picture_path] : [])
  const pictureSrc = preview ?? (picturePath && picturePath === row?.picture_path ? saved.data?.get(picturePath) : undefined)
  async function choosePicture(f: File | undefined) {
    if (!f) return
    setBusy(true); setError(null)
    try {
      const { blob } = await compressImage(f)
      const path = await uploadPersonPicture(pid, blob)
      setFresh((x) => [...x, path]); setPicturePath(path); setPictureBytes(blob.size)
      setPreview((old) => { if (old) URL.revokeObjectURL(old); return URL.createObjectURL(blob) })
    } catch (e) { setError(e instanceof ImageProblem ? e.message : errText(e)) } finally { setBusy(false) }
  }
  const closeDialog = () => { void removePersonPictures(fresh.filter((x) => x !== picturePath || !savedOk.current)); onClose() }
  const savedOk = useRef(false)

  // A department is a team. The choices are the departments this person may edit (and the current one, to show it).
  const deptChoices: Team[] = row && !mine.some((t) => t.id === row.team_id) ? [...b.teams.filter((t) => t.id === row.team_id), ...mine] : mine
  const isCast = isActingTeam(b.teams.find((t) => t.id === teamId))
  // Only the roles of the chosen department show; with none chosen, every role of a department this person may edit shows.
  const roleChoices = useMemo(() => roles.filter((r) => (teamId ? r.team_id === teamId : mine.some((t) => t.id === r.team_id))).map((r) => r.name), [roles, teamId, mine])

  function pickDept(id: string) {
    if (id === '__new') { setNewDept(''); return }
    setTeamId(id)
    // a role that belongs to another department no longer fits
    const r = roles.find((x) => x.name.toLowerCase() === role.toLowerCase())
    if (r && r.team_id !== id) setRole('')
  }
  function pickRole(v: string) {
    setRole(v)
    const r = roles.find((x) => x.name.toLowerCase() === v.toLowerCase())
    if (r) setTeamId(r.team_id)   // a role gives its department
  }
  async function addDept() {
    const nm = (newDept ?? '').trim()
    if (!nm) return
    setError(null)
    const { data, error: e } = await supabase.rpc('add_department', { pid, dept_name: nm, hod_role_name: newHead.trim() || null })
    if (e) { setError(errText(e)); return }
    await qcRefresh()
    setTeamId(data as string); setNewDept(null); setNewHead(''); setRole('')
  }
  const qc = useQueryClient()
  async function qcRefresh() { await qc.invalidateQueries({ queryKey: ['project', pid] }); onSaved() }

  async function fromScript() {
    if (!row) return
    setBusy(true); setError(null)
    try {
      const { error: e } = await supabase.rpc('person_scenes_from_script', { person: row.id })
      if (e) throw e
      const { data, error: e2 } = await supabase.from('person_scenes').select('scene_id').eq('person_id', row.id)
      if (e2) throw e2
      setPicked([...new Set([...picked, ...(data as { scene_id: string }[]).map((x) => x.scene_id)])])
      onSaved()
    } catch (e) { setError(errText(e)) } finally { setBusy(false) }
  }

  async function save() {
    setBusy(true); setError(null)
    try {
      if (!auto && !name.trim() && !row?.account_id) throw new Error('Enter a name.')
      if (!teamId) throw new Error('Choose a department.')
      const rn = role.trim()
      // A role typed in that the department does not have yet is added to the department's roles.
      if (rn && !roles.some((r) => r.name.toLowerCase() === rn.toLowerCase())) {
        const { error: e } = await supabase.from('team_roles').insert({ project_id: pid, team_id: teamId, name: rn })
        if (e) throw e
      }
      const base = { name: name.trim(), role: rn, character: isCast ? character.trim() : '', notes, all_scenes: allScenes, picture_path: picturePath, picture_bytes: picturePath ? pictureBytes : 0 }
      let id = row?.id
      if (row) {
        const patch: Record<string, unknown> = { ...base }
        if (teamId !== row.team_id) patch.team_id = teamId
        const { data, error: e } = await supabase.from('cast_crew_rows').update(patch).eq('id', row.id).eq('updated_at', row.updated_at).select('id')
        if (e) throw e
        if (!data?.length) throw new Error('Someone saved this person while you were editing. Close it and open it again.')
      } else {
        const { data, error: e } = await supabase.from('cast_crew_rows').insert({ project_id: pid, team_id: teamId, ...base }).select('id').single()
        if (e) throw e
        id = data.id as string
      }
      if (id) {
        const add = picked.filter((x) => !sceneIds.includes(x)), drop = sceneIds.filter((x) => !picked.includes(x))
        if (add.length) { const { error: e } = await supabase.from('person_scenes').insert(add.map((scene_id) => ({ person_id: id, scene_id, project_id: pid }))); if (e) throw e }
        if (drop.length) { const { error: e } = await supabase.from('person_scenes').delete().eq('person_id', id).in('scene_id', drop); if (e) throw e }
      }
      if (seeContacts && id) {
        const had = Boolean(contact)
        if (!phone.trim() && !email.trim()) { if (had) { const { error: e } = await supabase.from('cast_crew_contacts').delete().eq('row_id', id); if (e) throw e } }
        else if (phone.trim() !== (contact?.phone ?? '') || email.trim() !== (contact?.email ?? '')) {
          const { error: e } = await supabase.from('cast_crew_contacts').upsert({ row_id: id, project_id: pid, phone: phone.trim(), email: email.trim() })
          if (e) throw e
        }
      }
      savedOk.current = true
      // pictures that are no longer used: the one this person had before, and any chosen and then replaced in this dialog
      void removePersonPictures([...(row?.picture_path && row.picture_path !== picturePath ? [row.picture_path] : []), ...fresh.filter((x) => x !== picturePath)])
      onSaved(); onClose()
    } catch (e) { setError(errText(e)) } finally { setBusy(false) }
  }
  async function remove() {
    if (!row) return
    setBusy(true); setError(null)
    try {
      const { data, error: e } = await supabase.from('cast_crew_rows').delete().eq('id', row.id).select('id')
      if (e) throw e
      if (!data?.length) throw new Error('You do not have permission to do that.')
      void removePersonPictures([...(row.picture_path ? [row.picture_path] : []), ...fresh])
      savedOk.current = true
      onSaved(); onClose()
    } catch (e) { setError(errText(e)) } finally { setBusy(false) }
  }
  const dis = !editable || busy
  const field = (id: string, text: string, node: React.ReactNode, hint?: string) => <div className="lb-field"><label htmlFor={id}>{text}</label>{node}{hint && <span className="lb-caption">{hint}</span>}</div>
  const freeScenes = scenes.filter((s) => s.status === 'active' && !picked.includes(s.id))
  const label = (id: string) => { const i = scenes.findIndex((s) => s.id === id); return { s: scenes[i], pos: i + 1 } }
  return (
    <Dialog bare wide title={row ? 'Person' : 'New person'} onClose={closeDialog}>
        <div className="lb-spread">
          <h2 className="lb-heading" style={{ margin: 0 }}>{row ? (displayName(row) || row.character || row.role || 'Person') : 'Add a person'}</h2>
          <span className="lb-row">
            {auto && <Badge kind="plain">From the script</Badge>}
            {row?.account_id && <Badge kind="plain">Has an account</Badge>}
            {former && <Badge kind="omitted">Former member</Badge>}
          </span>
        </div>

        <div className="lb-field">
          <label>Picture</label>
          <span className="lb-row" style={{ alignItems: 'center' }}>
            <PersonPhoto name={name} src={pictureSrc} size={72} onOpen={pictureSrc ? () => setShown(true) : undefined} />
            {editable && !former && (
              <span className="lb-row">
                <label className="lb-btn lb-btn--sm" style={{ cursor: 'pointer' }}>{picturePath ? 'Change picture' : 'Add a picture'}
                  <input type="file" accept="image/*" hidden disabled={busy} onChange={(e) => { void choosePicture(e.target.files?.[0]); e.target.value = '' }} /></label>
                {picturePath && <button type="button" className="lb-btn lb-btn--sm lb-btn--danger" disabled={busy} onClick={() => { setPicturePath(null); setPictureBytes(0); setPreview(null) }}>Remove picture</button>}
              </span>
            )}
          </span>
          {shown && pictureSrc && <PhotoOverlay src={pictureSrc} alt={name || 'Person'} onClose={() => setShown(false)} />}
        </div>
        <div className="lb-shotgrid">
          {field('cc-name', 'Name', <input id="cc-name" className="lb-input" value={name} maxLength={120} disabled={dis} onChange={(e) => setName(e.target.value)} placeholder={auto ? 'Not cast yet' : ''} />)}
          {field('cc-dept', 'Department', newDept !== null ? (
            <span className="lb-row lb-choice-add">
              <input id="cc-dept" className="lb-input" autoFocus value={newDept} maxLength={60} placeholder="New department" aria-label="New department" onChange={(e) => setNewDept(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void addDept() } else if (e.key === 'Escape') { e.stopPropagation(); setNewDept(null) } }} />
              <input className="lb-input" value={newHead} maxLength={120} placeholder="Role of its head" aria-label="Role of the head of this department" onChange={(e) => setNewHead(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void addDept() } else if (e.key === 'Escape') { e.stopPropagation(); setNewDept(null) } }} />
              <button type="button" className="lb-btn lb-btn--sm" disabled={!newDept.trim() || !newHead.trim()} onClick={() => void addDept()}>Add</button>
              <button type="button" className="lb-btn lb-btn--sm lb-btn--quiet" onClick={() => setNewDept(null)}>Cancel</button>
            </span>
          ) : (
            <select id="cc-dept" className="lb-input" value={teamId} disabled={dis} onChange={(e) => pickDept(e.target.value)}>
              <option value="">Choose a department</option>
              {deptChoices.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              {admin && <option value="__new">Add a department…</option>}
            </select>
          ), isCast ? 'Everyone in Acting is cast.' : 'Choosing a role sets the department. Choosing a department shows only its roles.')}
        </div>
        <div className="lb-shotgrid">
          {field('cc-role', 'Role', <Choice id="cc-role" noun="role" value={role} options={roleChoices} disabled={dis} maxLength={120} onChange={pickRole} />, teamId ? 'A role you add here is kept for this department.' : 'Choose a role or a department.')}
          {isCast && field('cc-char', 'Character', <input id="cc-char" className="lb-input" value={character} maxLength={120} disabled={dis} onChange={(e) => setCharacter(e.target.value)} />, auto ? 'Found in the script. You can rename it.' : 'The part this person plays.')}
        </div>
        {seeContacts ? (
          <div className="lb-shotgrid">
            {field('cc-phone', 'Phone', <input id="cc-phone" type="tel" className="lb-input" value={phone} maxLength={40} disabled={dis} onChange={(e) => setPhone(e.target.value)} />)}
            {field('cc-email', 'Email', <input id="cc-email" type="email" className="lb-input" value={email} maxLength={200} disabled={dis} onChange={(e) => setEmail(e.target.value)} />, 'The call sheet is sent to this address. A person who joins with this email is matched to this entry.')}
          </div>
        ) : contact && (contact.phone || contact.email) ? (
          <div className="lb-shotgrid">
            {field('cc-phone', 'Phone', <input id="cc-phone" type="tel" className="lb-input" value={contact.phone ?? ''} disabled readOnly />)}
            {field('cc-email', 'Email', <input id="cc-email" type="email" className="lb-input" value={contact.email ?? ''} disabled readOnly />, 'Only you and the production team see these.')}
          </div>
        ) : null}
        <div className="lb-field">
          <span className="lb-label">Scenes</span>
          <label className="lb-check">
            <input type="checkbox" checked={allScenes} disabled={dis} onChange={(e) => setAllScenes(e.target.checked)} />
            <span><strong>All scenes</strong> <span className="lb-caption">needed in every scene of the script, including scenes added later</span></span>
          </label>
          {picked.length === 0 && !allScenes && <span className="lb-caption">No scenes yet. Add the scenes this person is needed in.</span>}
          <ul className="lb-unlist">
            {picked.map((id) => {
              const { s, pos } = label(id)
              return (
                <li key={id} style={{ gap: 10, minHeight: 44 }}>
                  <SceneChip n={s?.display_number ?? null} position={s ? pos : undefined} />
                  <span style={{ flex: 1, minWidth: 0 }}>{s?.heading || 'Scene'}</span>
                  {!dis && <button type="button" className="lb-btn lb-btn--sm lb-btn--quiet" aria-label={`Remove scene ${s?.display_number ?? pos}`} onClick={() => setPicked(picked.filter((x) => x !== id))}>Remove</button>}
                </li>
              )
            })}
          </ul>
          {!dis && (
            <div className="lb-row">
              <select className="lb-input" style={{ flex: 1, minWidth: 0 }} aria-label="Add a scene" value={pickScene} onChange={(e) => { const v = e.target.value; if (v) setPicked([...picked, v]); setPickScene('') }}>
                <option value="">Add a scene…</option>
                {freeScenes.map((s) => <option key={s.id} value={s.id}>{(s.display_number ?? String(scenes.indexOf(s) + 1)) + '  ' + (s.heading || 'No heading')}</option>)}
              </select>
              {isCast && row && character.trim() && <button type="button" className="lb-btn lb-btn--sm" disabled={busy} onClick={() => void fromScript()}>Fill from the script</button>}
            </div>
          )}
        </div>
        {field('cc-notes', 'Notes', <textarea id="cc-notes" className="lb-input lb-textarea" rows={2} value={notes} maxLength={500} disabled={dis} onChange={(e) => setNotes(e.target.value)} />)}
        {row && <p className="lb-caption">Last edited {new Date(row.updated_at).toLocaleString()}.</p>}
        {error && <p className="lb-error" role="alert">{error}</p>}
        <div className="lb-actions" style={{ justifyContent: 'space-between' }}>
          <span className="lb-row">
            {row && editable && <button className="lb-btn lb-btn--danger" disabled={busy} onClick={() => (confirmDelete ? remove() : setConfirmDelete(true))}>{confirmDelete ? 'Really delete this person' : 'Delete'}</button>}
          </span>
          <span className="lb-row">
            <button className="lb-btn" onClick={closeDialog}>Close</button>
            {editable && <button className="lb-btn lb-btn--primary" disabled={busy} onClick={save}>{busy ? 'Saving' : row ? 'Save' : 'Add'}</button>}
          </span>
        </div>
      </Dialog>
  )
}

const SUB_KEY = 'lb-cast-sub-'

export default function CastCrew() {
  const { b, pid } = useOutletContext<Ctx>()
  const qc = useQueryClient()
  const nav = useNavigate()
  const { sub } = useParams()
  const seeContacts = canSeeContacts(b)
  const q = useCastCrew(pid, true)   // the database returns every contact to those who may see them, and a person's own contact to them
  const scenesQ = useScenes(pid)
  const rows = useMemo(() => q.data?.rows ?? [], [q.data])
  const contacts = q.data?.contacts ?? new Map<string, CrewContact>()
  const roles = useMemo(() => q.data?.roles ?? [], [q.data])
  const sceneMap = q.data?.scenes ?? new Map<string, string[]>()
  const def = SECTIONS.find((s) => s.path === 'cast')!
  const st = navState(b, def)
  const mine = teamsICanEditCrew(b)
  const [open, setOpen] = useState<{ id: string | null } | null>(null)
  // Cast and Crew are two sub pages of this section (/cast/cast and /cast/crew). Without one in the address, the last used opens.
  const remembered = (() => { try { return localStorage.getItem(SUB_KEY + pid) } catch { return null } })()
  const show: CrewKind = sub === 'cast' || sub === 'crew' ? sub : remembered === 'cast' ? 'cast' : 'crew'
  const go = (k: CrewKind) => { try { localStorage.setItem(SUB_KEY + pid, k) } catch { /* private window */ } nav(`/p/${pid}/cast/${k}`) }
  const [teamFilter, setTeamFilter] = useState('')
  const [note, setNote] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const refresh = () => { void qc.invalidateQueries({ queryKey: ['castcrew', pid] }) }
  const sceneLabelOf = useMemo(() => {
    const all = scenesQ.data ?? []
    return new Map(all.map((s, i) => [s.id, s.display_number ?? String(i + 1)]))
  }, [scenesQ.data])
  const sceneText = useMemo(() => new Map([...sceneMap].map(([pidKey, ids]) => [pidKey, ids.map((x) => sceneLabelOf.get(x) ?? '').filter(Boolean)])), [sceneMap, sceneLabelOf])
  const pdf = useReportDownload(fileSafe(b.project.name) + '-cast-and-crew', (size) => buildReportPdf(castCrewReport({ project: b.project.name, size, rows, contacts, withContacts: seeContacts, teams: b.teams, scenes: sceneText })))


  async function detect() {
    setError(null); setNote(null)
    const { data, error: e } = await supabase.rpc('detect_cast', { pid })
    if (e) { setError(errText(e)); return }
    setNote(data ? `${data} ${data === 1 ? 'character' : 'characters'} added from the script, with the scenes they speak in. They belong to the Acting department.` : 'Every speaking character is already on the list.')
    refresh()
  }

  // The department filter belongs to Crew only: everyone in Acting is cast.
  const shown = rows.filter((r) => r.kind === show && (show === 'cast' || !teamFilter || r.department === teamFilter))
  const rowMode = (show === 'cast' ? ' lb-ccrow--cast' : '') + (seeContacts ? '' : show === 'cast' ? 'nc' : ' lb-ccrow--nocontact')
  const openRow = open?.id ? rows.find((r) => r.id === open.id) ?? null : null
  const counts = { cast: rows.filter((r) => r.kind === 'cast').length, crew: rows.filter((r) => r.kind === 'crew').length }
  const canAdd = mine.length > 0
  const compact = mine.length === 0   // people who edit nobody see a simple list: picture, name, role
  const urls = usePeopleUrls(useMemo(() => rows.map((r) => r.picture_path).filter((x): x is string => Boolean(x)), [rows]))
  const [photo, setPhoto] = useState<{ src: string; name: string } | null>(null)
  const photoOf = (r: CrewRow) => (r.picture_path ? urls.data?.get(r.picture_path) : undefined)
  const nameOf = (r: CrewRow) => displayName(r) || r.character || r.role || ''
  const roleOf = (r: CrewRow) => (r.kind === 'cast' ? (r.character ? `as ${r.character}` : r.role) : r.role)
  if (st.locked) {
    return (
      <>
        <PageHeader title="Cast and crew" />
        <EmptyState title="Cast and crew is not open to your team" action={isOwnerOrAdmin(b) ? <Link className="lb-btn" to="../team">Open Team and access</Link> : undefined}>The admin can change this in Team and access.</EmptyState>
      </>
    )
  }

  return (
    <>
      <PageHeader title="Cast and crew"
        info={<><span><b>{counts.cast}</b> cast</span><span><b>{counts.crew}</b> crew</span></>}
        menu={st.locked ? undefined : [
          { label: 'Add person', icon: 'plus', hidden: !canAdd, onClick: () => setOpen({ id: null }) },
          { label: 'Detect cast from the script', icon: 'users', hidden: !canAdd || show !== 'cast', onClick: () => void detect() },
          { label: 'Download cast and crew PDF', icon: 'download', hidden: rows.length === 0 || !canDownload(b, 'cast'), onClick: () => void pdf.go() },
        ]}
        quick={<>
          <div className="lb-seg" role="group" aria-label="Show">
            {([['cast', `Cast ${counts.cast}`], ['crew', `Crew ${counts.crew}`]] as const).map(([k, l]) => (
              <button key={k} type="button" aria-pressed={show === k} aria-current={show === k ? 'true' : undefined} onClick={() => go(k)}>{l}</button>
            ))}
          </div>
          {show === 'crew' && <select className="lb-input" style={{ width: 'auto' }} aria-label="Department" value={teamFilter} onChange={(e) => setTeamFilter(e.target.value)}>
            <option value="">All departments</option>{[...new Set(rows.filter((r) => r.kind === 'crew').map((r) => r.department).filter(Boolean))].sort().map((d) => <option key={d} value={d}>{d}</option>)}
          </select>}
        </>} />
      {pdf.error && <p className="lb-error" role="alert">{pdf.error}</p>}
      {note && <p className="lb-caption" role="status">{note}</p>}
      {error && <p className="lb-error" role="alert">{error}</p>}
      {rows.length === 0 && !q.isLoading && <EmptyState title="Nobody on the list yet">Add people one at a time, or detect the cast from the speaking characters in the script.</EmptyState>}
      {rows.length > 0 && compact && (
        <div className="lb-box">
          {shown.map((r) => (
            <div key={r.id} className="lb-tr lb-pplrow">
              <PersonPhoto name={nameOf(r)} src={photoOf(r)} size={44} onOpen={photoOf(r) ? () => setPhoto({ src: photoOf(r)!, name: nameOf(r) }) : undefined} />
              <span className="lb-stack" style={{ gap: 0, minWidth: 0 }}>
                <span className="lb-body-strong">{isFormer(r) ? <span className="lb-muted">Former member</span> : r.name || <span className="lb-muted">{r.kind === 'cast' ? 'Not cast yet' : 'No name'}</span>}</span>
                <span className="lb-caption">{roleOf(r) || '–'}</span>
              </span>
            </div>
          ))}
          {shown.length === 0 && <p className="lb-caption" style={{ padding: 16 }}>{show === 'cast' ? 'No cast yet.' : 'No crew yet.'}</p>}
        </div>
      )}
      {rows.length > 0 && !compact && (
        <div className="lb-sheet">
          <div className={'lb-thead lb-ccrow lb-cchead' + rowMode}><span>{show === 'cast' ? 'Actor' : 'Name'}</span><span>{show === 'cast' ? 'Character' : 'Role'}</span>{show === 'crew' && <span>Department</span>}<span>Scenes</span>{seeContacts && <span>Contact</span>}<span className="lb-cclock" /></div>
          {shown.map((r) => {
            const editable = canEditCrewFor(b, r.team_id)
            const c = contacts.get(r.id)
            const n = sceneMap.get(r.id)?.length ?? 0
            return (
              <SwipeRow key={r.id} label={displayName(r) || r.character || r.role || 'this person'} canDelete={editable} confirmText="The person is removed from the Cast and crew list. This cannot be undone."
                onDelete={async () => { const { data, error: e } = await supabase.from('cast_crew_rows').delete().eq('id', r.id).select('id'); if (e) throw new Error(errText(e)); if (!data?.length) throw new Error('You do not have permission to do that.'); refresh() }}>
              <div className={'lb-ccrow lb-ccitem is-click' + rowMode} {...rowOpen(() => setOpen({ id: r.id }))}>
                <button className="lb-shotdesc" onClick={() => setOpen({ id: r.id })} aria-label={`Open ${displayName(r) || r.character || r.role}`}>
                  <PersonPhoto name={nameOf(r)} src={photoOf(r)} size={36} onOpen={photoOf(r) ? () => setPhoto({ src: photoOf(r)!, name: nameOf(r) }) : undefined} />
                  {isFormer(r) ? <span className="lb-muted">Former member</span> : r.name || <span className="lb-muted">{r.kind === 'cast' ? 'Not cast yet' : 'No name'}</span>}
                  {r.auto && <Badge kind="plain">Script</Badge>}
                  {r.account_id && <Badge kind="plain">Account</Badge>}
                </button>
                <span className="lb-shotcell">{r.kind === 'cast' ? (r.character ? <><span className="lb-muted">as </span>{r.character}</> : r.role || <span className="lb-muted lb-dash">–</span>) : r.role || <span className="lb-muted lb-dash">–</span>}</span>
                {show === 'crew' && <span className="lb-shotcell">{r.department || <span className="lb-muted lb-dash">–</span>}</span>}
                <span className="lb-shotcell">{r.all_scenes ? 'All scenes' : n ? `${n} ${n === 1 ? 'scene' : 'scenes'}` : <span className="lb-muted lb-dash">–</span>}</span>
                {seeContacts && <span className="lb-shotcell">{c && (c.phone || c.email) ? <>{c.phone}{c.phone && c.email ? ' · ' : ''}{c.email}</> : <span className="lb-muted lb-dash">–</span>}</span>}
                <span className="lb-cclock">{!editable && <span className="lb-rolock" title="Read only"><Icon name="lock" /><span className="lb-sr">Read only</span></span>}</span>
              </div>
              </SwipeRow>
            )
          })}
          {shown.length === 0 && <p className="lb-caption" style={{ padding: 16 }}>{show === 'cast' ? 'No cast yet. Add a person in Acting, or detect the cast from the script.' : teamFilter ? 'No crew in this department.' : 'No crew yet. Add a person, or look under Cast.'}</p>}
        </div>
      )}
      {photo && <PhotoOverlay src={photo.src} alt={photo.name || 'Person'} onClose={() => setPhoto(null)} />}
      {open && (open.id === null || openRow) && (
        <RowDialog key={open.id ?? 'new'} row={openRow} contact={openRow ? contacts.get(openRow.id) : undefined} roles={roles as TeamRole[]}
          sceneIds={openRow ? sceneMap.get(openRow.id) ?? [] : []} startCast={show === 'cast'} onClose={() => setOpen(null)} onSaved={refresh} />
      )}
    </>
  )
}
