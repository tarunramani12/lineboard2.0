import { useMemo, useRef, useState } from 'react'
import { Link, useOutletContext, useSearchParams } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { navState, type Ctx } from '../components/ProjectLayout'
import { PageHeader } from '../components/PageHeader'
import { PhotoOverlay } from '../components/PhotoOverlay'
import { ScenePicker } from '../components/ScenePicker'
import { Badge, EmptyState, Icon, useAction } from '../components/ui'
import { removeMoodFiles, uploadMoodImage, useMoodUrls } from '../lib/bible'
import { friendlyError } from '../lib/errors'
import { boardHasScene, boardScenesText, useMoodBoards, type Board, type BoardImage } from '../lib/moodboard'
import { isOwnerOrAdmin, levelFor, useScenes } from '../lib/project'
import { sceneChoices } from '../lib/props'
import { SECTIONS } from '../lib/sections'
import { ImageProblem, compressImage } from '../lib/storyboard'
import { supabase } from '../lib/supabase'

const errText = (e: unknown) => (e instanceof ImageProblem ? e.message : friendlyError(e))

/** One board on the whole page: title, the notes first, the scenes, then all the pictures like a storyboard. */
function BoardSheet({ board, images, linked, sceneOptions, editable, urls, pid, onChanged, onClose, onDeleted }: {
  board: Board; images: BoardImage[]; linked: string[]; sceneOptions: { id: string; label: string }[]; editable: boolean
  urls: Map<string, string> | undefined; pid: string; onChanged: () => void; onClose: () => void; onDeleted: () => void
}) {
  const [title, setTitle] = useState(board.title)
  const [notes, setNotes] = useState(board.notes)
  const [allScenes, setAllScenes] = useState(board.all_scenes)
  const [picked, setPicked] = useState<Set<string>>(new Set(linked))
  const [over, setOver] = useState<BoardImage | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const act = useAction()
  const fileRef = useRef<HTMLInputElement>(null)

  async function saveText(patch: Partial<Pick<Board, 'title' | 'notes'>>) {
    await act.run(async () => {
      const { error } = await supabase.from('mood_boards').update(patch).eq('id', board.id)
      if (error) throw error
      onChanged()
    }, errText)
  }
  async function saveScenes(nextPicked: Set<string>, nextAll: boolean) {
    const before = new Set(linked)
    setPicked(nextPicked); setAllScenes(nextAll)
    await act.run(async () => {
      if (nextAll !== board.all_scenes) { const { error } = await supabase.from('mood_boards').update({ all_scenes: nextAll }).eq('id', board.id); if (error) throw error }
      const add = [...nextPicked].filter((x) => !before.has(x)), del = [...before].filter((x) => !nextPicked.has(x))
      if (add.length) { const { error } = await supabase.from('mood_board_scenes').insert(add.map((scene_id) => ({ board_id: board.id, scene_id, project_id: pid }))); if (error) throw error }
      if (del.length) { const { error } = await supabase.from('mood_board_scenes').delete().eq('board_id', board.id).in('scene_id', del); if (error) throw error }
      onChanged()
    }, errText)
  }
  async function addPictures(files: FileList | null) {
    if (!files?.length) return
    await act.run(async () => {
      let pos = images.reduce((m, i) => Math.max(m, i.position), -1) + 1
      for (const [n, f] of [...files].entries()) {
        setBusy(`Picture ${n + 1} of ${files.length}`)
        const { blob } = await compressImage(f)
        const path = await uploadMoodImage(pid, blob)
        const { error } = await supabase.from('mood_board_images').insert({ board_id: board.id, project_id: pid, image_path: path, bytes: blob.size, position: pos++ })
        if (error) { void removeMoodFiles([path]); throw error }
        onChanged()
      }
    }, errText)
    setBusy(null); if (fileRef.current) fileRef.current.value = ''
  }
  async function removePicture(img: BoardImage) {
    await act.run(async () => {
      const { error } = await supabase.from('mood_board_images').delete().eq('id', img.id)
      if (error) throw error
      void removeMoodFiles([img.image_path]); onChanged()
    }, errText)
  }
  async function saveCaption(img: BoardImage, caption: string) {
    if (caption === img.caption) return
    await act.run(async () => { const { error } = await supabase.from('mood_board_images').update({ caption }).eq('id', img.id); if (error) throw error; onChanged() }, errText)
  }
  async function deleteBoard() {
    if (!window.confirm(`Delete the board "${board.title}" and its pictures?`)) return
    await act.run(async () => {
      const { error } = await supabase.from('mood_boards').delete().eq('id', board.id)
      if (error) throw error
      void removeMoodFiles(images.map((i) => i.image_path)); onDeleted()
    }, errText)
  }

  return (
    <article className="lb-card lb-stack lb-bdsheet" aria-label={`Mood board, ${board.title}`}>
      <div className="lb-spread">
        <button className="lb-btn" onClick={onClose}>All boards</button>
        {editable && <button className="lb-btn lb-btn--danger" disabled={act.busy} onClick={() => void deleteBoard()}>Delete board</button>}
      </div>
      {act.error && <p className="lb-error" role="alert">{act.error}</p>}
      <div className="lb-field"><label htmlFor="mb-title">Title</label>
        {editable
          ? <input id="mb-title" className="lb-input" maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} onBlur={() => { const t = title.trim(); if (!t) setTitle(board.title); else if (t !== board.title) void saveText({ title: t }) }} />
          : <h2 className="lb-heading" style={{ margin: 0 }}>{board.title}</h2>}
      </div>
      <div className="lb-field"><label htmlFor="mb-notes">Notes</label>
        {editable
          ? <textarea id="mb-notes" className="lb-input lb-bdarea" rows={9} maxLength={8000} style={{ minHeight: '14.5em' }} value={notes} onChange={(e) => setNotes(e.target.value)} onBlur={() => { if (notes !== board.notes) void saveText({ notes }) }} placeholder="Colour, light, mood, references, anything the crew should feel." />
          : <span className="lb-bdtext">{board.notes || <span className="lb-muted">–</span>}</span>}
      </div>
      <ScenePicker options={sceneOptions} picked={picked} allScenes={allScenes} disabled={!editable || act.busy} onChange={(p, all) => void saveScenes(p, all)} allHint="The board belongs to every scene." />
      <div className="lb-spread">
        <span className="lb-label">Pictures ({images.length})</span>
        {editable && (
          <span className="lb-row">
            <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => void addPictures(e.target.files)} />
            <button className="lb-btn lb-btn--primary" disabled={act.busy} onClick={() => fileRef.current?.click()}><Icon name="plus" /> {busy ?? 'Add pictures'}</button>
          </span>
        )}
      </div>
      {images.length === 0 ? <p className="lb-caption">{editable ? 'No pictures yet. Add one or more.' : 'No pictures on this board.'}</p> : (
        <div className="lb-mbpics">
          {images.map((img) => (
            <figure key={img.id} className="lb-mbpic">
              {urls?.get(img.image_path)
                ? <button type="button" className="lb-mbpic-btn" onClick={() => setOver(img)} aria-label={`Open picture ${img.caption || ''}`}><img src={urls.get(img.image_path)} alt={img.caption || board.title} loading="lazy" /></button>
                : <span className="lb-caption">Loading the picture…</span>}
              {editable
                ? <span className="lb-row"><input className="lb-input" style={{ flex: 1, minHeight: 36 }} maxLength={200} defaultValue={img.caption} placeholder="Caption" aria-label="Caption" onBlur={(e) => void saveCaption(img, e.target.value)} />
                    <button className="lb-btn lb-btn--sm lb-btn--danger" disabled={act.busy} onClick={() => void removePicture(img)} aria-label="Remove this picture">Remove</button></span>
                : img.caption && <figcaption className="lb-caption">{img.caption}</figcaption>}
            </figure>
          ))}
        </div>
      )}
      {over && urls?.get(over.image_path) && <PhotoOverlay src={urls.get(over.image_path)!} alt={over.caption || board.title} onClose={() => setOver(null)} />}
    </article>
  )
}

export default function MoodBoardPage() {
  const { b, pid } = useOutletContext<Ctx>()
  const qc = useQueryClient()
  const def = SECTIONS.find((s) => s.path === 'moodboard')!
  const st = navState(b, def)
  const editable = levelFor(b, 'moodboard') === 'edit'
  const q = useMoodBoards(pid)
  const scenesQ = useScenes(pid)
  const [sp, setSp] = useSearchParams()
  const [scene, setScene] = useState(() => sp.get('scene') ?? '')
  const act = useAction()
  const sceneOptions = useMemo(() => sceneChoices((scenesQ.data ?? []).filter((s) => s.status === 'active')), [scenesQ.data])
  const paths = useMemo(() => [...(q.data?.images.values() ?? [])].flat().map((i) => i.image_path), [q.data])
  const urls = useMoodUrls(paths)
  const refresh = () => { void qc.invalidateQueries({ queryKey: ['moodboards', pid] }) }
  const openId = sp.get('board')
  const boards = q.data?.boards ?? []
  const shown = scene ? boards.filter((x) => boardHasScene(x, q.data!.links, scene)) : boards

  async function addBoard() {
    const id = await act.run(async () => {
      const pos = boards.reduce((m, x) => Math.max(m, x.position), -1) + 1
      const { data, error } = await supabase.from('mood_boards').insert({ project_id: pid, title: 'Untitled board', position: pos }).select('id').single()
      if (error) throw error
      return data.id as string
    }, errText)
    if (id) { refresh(); setSp({ board: id }) }
  }

  if (st.locked) {
    return (<><PageHeader title="Mood board" /><EmptyState title="The mood board is not open to your team" action={isOwnerOrAdmin(b) ? <Link className="lb-btn" to="../team">Open Team and access</Link> : undefined}>The admin can change this in Team and access.</EmptyState></>)
  }
  const open = openId ? boards.find((x) => x.id === openId) : undefined
  return (
    <>
      <PageHeader title="Mood board"
        info={<span><b>{boards.length}</b> {boards.length === 1 ? 'board' : 'boards'}{editable ? '' : ', read only'}</span>}
        menu={[{ label: 'Add board', icon: 'plus', hidden: !editable, onClick: () => void addBoard() }]}
        quick={open ? <button className="lb-btn" onClick={() => setSp({})}>All boards</button> : (
          <>
            {editable && <button className="lb-btn lb-btn--primary" disabled={act.busy} onClick={() => void addBoard()}><Icon name="plus" /> Add board</button>}
            {sceneOptions.length > 0 && (
              <select className="lb-input" style={{ width: 'auto' }} aria-label="Show the boards of a scene" value={scene} onChange={(e) => setScene(e.target.value)}>
                <option value="">All boards</option>
                {sceneOptions.map((o) => <option key={o.id} value={o.id}>Scene {o.label}</option>)}
              </select>
            )}
          </>
        )} />
      {act.error && <p className="lb-error" role="alert">{act.error}</p>}
      {q.isLoading ? <p className="lb-caption" role="status">Loading</p> : open ? (
        <BoardSheet key={open.id} board={open} images={q.data!.images.get(open.id) ?? []} linked={q.data!.links.get(open.id) ?? []} sceneOptions={sceneOptions}
          editable={editable} urls={urls.data} pid={pid} onChanged={refresh} onClose={() => setSp({})} onDeleted={() => { refresh(); setSp({}) }} />
      ) : shown.length === 0 ? (
        <EmptyState title={boards.length ? 'No boards for that scene' : 'No boards yet'}>{boards.length ? 'Choose All boards to see everything.' : editable ? 'Add a board for a look, a place or a mood: notes and pictures together.' : 'Direction has not added any boards yet.'}</EmptyState>
      ) : (
        <div className="lb-mbgrid">
          {shown.map((x) => {
            const imgs = q.data!.images.get(x.id) ?? [], cover = imgs[0], src = cover ? urls.data?.get(cover.image_path) : undefined
            const sc = boardScenesText(x, q.data!.links)
            return (
              <button key={x.id} type="button" className="lb-card lb-mbcard" onClick={() => setSp({ board: x.id })}>
                <span className="lb-mbcover">{src ? <img src={src} alt="" loading="lazy" /> : <span className="lb-caption">{cover ? 'Loading…' : 'No picture yet'}</span>}</span>
                <span className="lb-body-strong">{x.title}</span>
                {x.notes && <span className="lb-caption lb-bdclamp">{x.notes}</span>}
                <span className="lb-row">{sc && <Badge kind="plain">{sc}</Badge>}<span className="lb-caption">{imgs.length} {imgs.length === 1 ? 'picture' : 'pictures'}</span></span>
              </button>
            )
          })}
        </div>
      )}
    </>
  )
}
