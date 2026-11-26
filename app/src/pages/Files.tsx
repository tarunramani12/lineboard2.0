import { useMemo, useRef, useState } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { navState, type Ctx } from '../components/ProjectLayout'
import { PageHeader } from '../components/PageHeader'
import { Dialog, EmptyState, Icon, useAction } from '../components/ui'
import { FILE_BUCKET, MAX_FILE_BYTES, downloadFile, kindOf, safeFileName, sizeText, useProjectFiles, type ProjectFile } from '../lib/files'
import { friendlyError } from '../lib/errors'
import { isOwnerOrAdmin, levelFor } from '../lib/project'
import { SECTIONS } from '../lib/sections'
import { supabase } from '../lib/supabase'
import { useProgressFile } from '../lib/progress'

const when = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })

/** Rename or move one file. */
function FileDialog({ file, folders, onClose, onSaved }: { file: ProjectFile; folders: string[]; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(file.name)
  const [folder, setFolder] = useState(file.folder)
  const act = useAction()
  return (
    <Dialog title="Rename or move" onClose={onClose}>
      <div className="lb-field"><label htmlFor="f-name">Name</label><input id="f-name" className="lb-input" maxLength={200} value={name} onChange={(e) => setName(e.target.value)} /></div>
      <div className="lb-field"><label htmlFor="f-folder">Folder</label>
        <input id="f-folder" className="lb-input" list="f-folders" maxLength={60} value={folder} placeholder="No folder" onChange={(e) => setFolder(e.target.value.replace(/[/\\]/g, ''))} />
        <datalist id="f-folders">{folders.map((f) => <option key={f} value={f} />)}</datalist>
      </div>
      {act.error && <p className="lb-error" role="alert">{act.error}</p>}
      <div className="lb-actions"><button className="lb-btn" onClick={onClose}>Cancel</button>
        <button className="lb-btn lb-btn--primary" disabled={act.busy || !name.trim()} onClick={() => void act.run(async () => {
          const { error } = await supabase.from('project_files').update({ name: name.trim(), folder: folder.trim() }).eq('id', file.id)
          if (error) throw error
          onSaved(); onClose()
        }, friendlyError)}>Save</button></div>
    </Dialog>
  )
}

export default function Files() {
  const { b, pid } = useOutletContext<Ctx>()
  const qc = useQueryClient()
  const def = SECTIONS.find((s) => s.path === 'files')!
  const st = navState(b, def)
  const editable = levelFor(b, 'files') === 'edit'
  const q = useProjectFiles(pid)
  const act = useAction()
  const progFile = useProgressFile(pid, true)
  const [folder, setFolder] = useState<string | null>(null)   // null = every file
  const [find, setFind] = useState('')
  const [target, setTarget] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [edit, setEdit] = useState<ProjectFile | null>(null)
  const pick = useRef<HTMLInputElement>(null)
  const refresh = () => { void qc.invalidateQueries({ queryKey: ['files', pid] }) }
  const files = q.data ?? []
  const folders = useMemo(() => [...new Set(files.map((f) => f.folder).filter(Boolean))].sort((a, z) => a.localeCompare(z)), [files])
  const shown = files.filter((f) => (folder === null || f.folder === folder) && (!find.trim() || f.name.toLowerCase().includes(find.trim().toLowerCase())))
  const nameOf = (uid: string | null) => b.people.find((p) => p.account_id === uid)?.name ?? ''
  const used = files.reduce((n, f) => n + f.size, 0)

  async function upload(list: FileList | null) {
    if (!list?.length) return
    const dest = (target || (folder ?? '')).trim().replace(/[/\\]/g, '')
    await act.run(async () => {
      for (const [i, f] of [...list].entries()) {
        if (f.size > MAX_FILE_BYTES) throw new Error(`"${f.name}" is ${sizeText(f.size)}. The limit is 25 MB for each file.`)
        setBusy(`File ${i + 1} of ${list.length}`)
        const path = `${pid}/${crypto.randomUUID()}-${safeFileName(f.name)}`
        const { error: ue } = await supabase.storage.from(FILE_BUCKET).upload(path, f, { contentType: f.type || 'application/octet-stream', upsert: false })
        if (ue) throw ue
        const { error } = await supabase.from('project_files').insert({ project_id: pid, folder: dest, name: f.name, path, size: f.size, mime: f.type })
        if (error) { void supabase.storage.from(FILE_BUCKET).remove([path]); throw error }
        refresh()
      }
    }, (e) => (e instanceof Error && !('code' in e) && !('statusCode' in e) ? e.message : friendlyError(e)))
    setBusy(null); if (pick.current) pick.current.value = ''
  }
  async function remove(f: ProjectFile) {
    if (!window.confirm(`Delete "${f.name}"?`)) return
    await act.run(async () => {
      const { error } = await supabase.from('project_files').delete().eq('id', f.id)
      if (error) throw error
      void supabase.storage.from(FILE_BUCKET).remove([f.path]); refresh()
    }, friendlyError)
  }

  if (st.locked) {
    return (<><PageHeader title="Files" /><EmptyState title="Files are not open to your team" action={isOwnerOrAdmin(b) ? <Link className="lb-btn" to="../team">Open Team and access</Link> : undefined}>The admin can change this in Team and access.</EmptyState></>)
  }
  return (
    <>
      <PageHeader title="Files"
        info={<span><b>{files.length}</b> {files.length === 1 ? 'file' : 'files'}, {sizeText(used)}{editable ? '' : ', read only'}</span>}
        menu={[{ label: 'Add files', icon: 'plus', hidden: !editable, onClick: () => pick.current?.click() }]}
        quick={<>
          {editable && <button className="lb-btn lb-btn--primary" disabled={act.busy} onClick={() => pick.current?.click()}><Icon name="plus" /> {busy ?? 'Add files'}</button>}
          <div className="lb-input" style={{ flex: '1 1 160px', display: 'flex', alignItems: 'center', gap: 8, padding: 0 }}>
            <Icon name="search" /><input className="lb-input" style={{ border: 0, background: 'none', boxShadow: 'none', flex: 1, minWidth: 0 }} placeholder="Find a file" aria-label="Find a file" value={find} onChange={(e) => setFind(e.target.value)} />
          </div>
        </>} />
      <input ref={pick} type="file" multiple hidden onChange={(e) => void upload(e.target.files)} />
      <section className="lb-card lb-stack" style={{ padding: 16 }} aria-label="Progress report">
        <div className="lb-spread">
          <div>
            <h2 className="lb-heading" style={{ margin: 0 }}>Progress report</h2>
            <span className="lb-caption">{progFile.data ? `A zip with the PDF and a CSV of the whole project. Updated ${progFile.data.updated ? new Date(progFile.data.updated).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'after the last wrapped day'}.` : 'It appears here after the first shoot day is wrapped, and is updated after every wrap.'}</span>
          </div>
          {progFile.data && <a className="lb-btn lb-btn--primary" href={progFile.data.url} download="progress-report.zip"><Icon name="download" /> Download</a>}
        </div>
      </section>
      {act.error && <p className="lb-error" role="alert">{act.error}</p>}
      <div className="lb-row" style={{ flexWrap: 'wrap' }} role="group" aria-label="Folders">
        <div className="lb-seg">
          <button type="button" aria-pressed={folder === null} onClick={() => setFolder(null)}>All files</button>
          {folders.map((f) => <button key={f} type="button" aria-pressed={folder === f} onClick={() => setFolder(f)}>{f}</button>)}
        </div>
        {editable && <input className="lb-input" style={{ maxWidth: 220, minHeight: 36 }} list="f-folders-up" maxLength={60} placeholder="Add into folder (optional)" aria-label="Folder for new files" value={target} onChange={(e) => setTarget(e.target.value.replace(/[/\\]/g, ''))} />}
        <datalist id="f-folders-up">{folders.map((f) => <option key={f} value={f} />)}</datalist>
      </div>
      {q.isLoading ? <p className="lb-caption" role="status">Loading</p> : shown.length === 0 ? (
        <EmptyState title={files.length ? 'No file matches' : 'No files yet'}>{files.length ? 'Clear the search or choose All files.' : editable ? 'Add contracts, permits, scripts, references: any file up to 25 MB. Everyone on the project can open them.' : 'Nobody has added a file yet.'}</EmptyState>
      ) : (
        <div className="lb-box">
          {shown.map((f) => (
            <div key={f.id} className="lb-tr lb-filerow">
              <span className="lb-filekind">{kindOf(f.name, f.mime)}</span>
              <span className="lb-stack" style={{ gap: 0, minWidth: 0 }}>
                <button type="button" className="lb-filename" onClick={() => void act.run(() => downloadFile(f), (e) => (e instanceof Error ? e.message : friendlyError(e)))}>{f.name}</button>
                <span className="lb-caption">{f.folder ? `${f.folder} · ` : ''}{sizeText(f.size)} · {when(f.created_at)}{nameOf(f.uploaded_by) ? ` · ${nameOf(f.uploaded_by)}` : ''}</span>
              </span>
              <span className="lb-row">
                <button className="lb-btn lb-btn--sm" onClick={() => void act.run(() => downloadFile(f), (e) => (e instanceof Error ? e.message : friendlyError(e)))}><Icon name="download" /> Open</button>
                {editable && <button className="lb-btn lb-btn--sm" onClick={() => setEdit(f)}>Rename or move</button>}
                {editable && <button className="lb-btn lb-btn--sm lb-btn--danger" onClick={() => void remove(f)}>Delete</button>}
              </span>
            </div>
          ))}
        </div>
      )}
      {edit && <FileDialog file={edit} folders={folders} onClose={() => setEdit(null)} onSaved={refresh} />}
    </>
  )
}
