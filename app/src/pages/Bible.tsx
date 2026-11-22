import { useEffect, useMemo, useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { navState, type Ctx } from '../components/ProjectLayout'
import { Badge, Choice, Dialog, EmptyState, useAction } from '../components/ui'
import { ASPECT_PRESETS, normalizeRatio } from '../lib/aspect'
import {
  CAMERA_FORMATS, DELIVERY_FORMATS, FRAME_RATES, RESOLUTIONS, bibleOwnerTeam, canEditBibleArea, draftFrom, sameDraft, type BibleArea,
  useBibleFormat, type FormatDraft,
} from '../lib/bible'
import { useReportDownload } from '../components/ReportButton'
import { PageHeader } from '../components/PageHeader'
import { canDownload } from '../lib/downloads'
import { bibleFileName, buildBiblePdf } from '../lib/biblePdf'
import { friendlyError } from '../lib/errors'
import { isOwnerOrAdmin, type Bundle } from '../lib/project'
import { SECTIONS } from '../lib/sections'
import { ImageProblem, useFrames } from '../lib/storyboard'
import { supabase } from '../lib/supabase'

const errText = (e: unknown) => (e instanceof ImageProblem || (e instanceof Error && !('code' in e)) ? (e as Error).message : friendlyError(e))

/** Who owns this part. The admins can hand it to another team; everyone else just reads the name. */
function OwnerLine({ b, pid, area }: { b: Bundle; pid: string; area: BibleArea }) {
  const qc = useQueryClient()
  const act = useAction()
  const team = bibleOwnerTeam(b, area)
  const name = b.teams.find((t) => t.id === team)?.name
  const noun = area === 'format' ? 'The format' : 'The moodboard'
  async function change(v: string) {
    await act.run(async () => {
      const { error } = await supabase.rpc('set_bible_owner', { pid, area, team_in: v || null })
      if (error) throw error
      await qc.invalidateQueries({ queryKey: ['project', pid] })
    }, errText)
  }
  return (
    <div className="lb-row" style={{ alignItems: 'center' }}>
      {isOwnerOrAdmin(b) ? (
        <>
          <label className="lb-caption" htmlFor={'bb-own-' + area}>{noun} is managed by</label>
          <select id={'bb-own-' + area} className="lb-input" style={{ width: 'auto' }} value={team ?? ''} disabled={act.busy} onChange={(e) => void change(e.target.value)}>
            <option value="">Only the admins</option>
            {b.teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </>
      ) : <span className="lb-caption">{noun} is managed by {name ?? 'the admins'}, its head of department and the people they allow.</span>}
      {act.error && <span className="lb-error" role="alert">{act.error}</span>}
    </div>
  )
}

// ---- Format tab --------------------------------------------------------------------------------

function FormatTab({ pid, ratio, canEdit, hasFrames }: { pid: string; ratio: string; canEdit: boolean; hasFrames: boolean }) {
  const qc = useQueryClient()
  const q = useBibleFormat(pid, true)
  const saved = useMemo(() => draftFrom(q.data), [q.data])
  const [draft, setDraft] = useState<FormatDraft>(saved)
  useEffect(() => { setDraft(saved) }, [saved])
  const act = useAction()
  const rat = useAction()
  const [pending, setPending] = useState<string | null>(null)
  const dirty = !sameDraft(draft, saved)
  const set = <K extends keyof FormatDraft>(k: K, v: FormatDraft[K]) => setDraft((d) => ({ ...d, [k]: v }))

  async function save() {
    await act.run(async () => {
      const { error } = await supabase.from('project_bible').upsert({ project_id: pid, ...draft }, { onConflict: 'project_id' })
      if (error) throw error
      await qc.invalidateQueries({ queryKey: ['bible', pid] })
    }, errText)
  }
  function chooseRatio(v: string) {
    if (!v) return
    const n = normalizeRatio(v)
    if (!n) { rat.setError('That is not a usable shape. Use two numbers such as 16:9 or 2.39:1.'); return }
    if (n === ratio) { rat.setError(null); return }
    if (hasFrames) { rat.setError(null); setPending(n) } else void applyRatio(n)
  }
  async function applyRatio(n: string) {
    setPending(null)
    await rat.run(async () => {
      const { error } = await supabase.rpc('set_aspect_ratio', { pid, ratio: n })
      if (error) throw error
      await qc.invalidateQueries({ queryKey: ['project', pid] })
    }, errText)
  }
  const ratioOptions = ASPECT_PRESETS.includes(ratio) ? ASPECT_PRESETS : [...ASPECT_PRESETS, ratio]

  return (
    <div className="lb-card lb-stack" style={{ maxWidth: 720 }}>
      <div className="lb-field">
        <label htmlFor="bb-ratio">Aspect ratio</label>
        <Choice id="bb-ratio" value={ratio} onChange={chooseRatio} options={ratioOptions} disabled={!canEdit || rat.busy} maxLength={12} noun="aspect ratio" />
        <span className="lb-caption">Storyboard frames, drawings and the storyboard PDF follow this shape. Add new takes a number such as 2.39 or a pair such as 5:4.</span>
        {rat.error && <span className="lb-error" role="alert">{rat.error}</span>}
      </div>
      <div className="lb-field"><label htmlFor="bb-fps">Frame rate (frames per second)</label>
        <Choice id="bb-fps" value={draft.frame_rate} onChange={(v) => set('frame_rate', v)} options={FRAME_RATES} disabled={!canEdit} maxLength={30} noun="frame rate" /></div>
      <div className="lb-field"><label htmlFor="bb-res">Resolution</label>
        <Choice id="bb-res" value={draft.resolution} onChange={(v) => set('resolution', v)} options={RESOLUTIONS} disabled={!canEdit} maxLength={60} noun="resolution" /></div>
      <div className="lb-field"><label htmlFor="bb-cam">Camera format</label>
        <Choice id="bb-cam" value={draft.camera_format} onChange={(v) => set('camera_format', v)} options={CAMERA_FORMATS} disabled={!canEdit} maxLength={120} noun="camera format" /></div>
      <div className="lb-field"><label htmlFor="bb-del">Delivery</label>
        <Choice id="bb-del" value={draft.delivery} onChange={(v) => set('delivery', v)} options={DELIVERY_FORMATS} disabled={!canEdit} maxLength={120} noun="delivery format" /></div>
      <div className="lb-field"><label htmlFor="bb-look">Colour and look</label>
        <textarea id="bb-look" className="lb-input lb-textarea" rows={3} maxLength={3000} value={draft.look_notes} disabled={!canEdit} placeholder="Cold blues, practical lights, a LUT name" onChange={(e) => set('look_notes', e.target.value)} /></div>
      <div className="lb-field"><label htmlFor="bb-notes">Notes</label>
        <textarea id="bb-notes" className="lb-input lb-textarea" rows={4} maxLength={5000} value={draft.notes} disabled={!canEdit} onChange={(e) => set('notes', e.target.value)} /></div>
      {act.error && <p className="lb-error" role="alert">{act.error}</p>}
      {canEdit ? (
        <div className="lb-actions" style={{ justifyContent: 'flex-start' }}>
          <button className="lb-btn lb-btn--primary" disabled={!dirty || act.busy} onClick={save}>{act.busy ? 'Saving' : 'Save changes'}</button>
          {dirty && <span className="lb-caption">Unsaved changes. The aspect ratio saves as soon as you choose it.</span>}
        </div>
      ) : <></>}
      {pending && (
        <Dialog title="Change the aspect ratio?" onClose={() => setPending(null)} badge={<Badge kind="stale">Frames keep their picture</Badge>}>
          <p>New frames and the storyboard PDF will use {pending}. Frames already marked done keep their picture and are shown inside the new shape without being stretched. Frames still being drawn use the new shape the next time they are opened.</p>
          <div className="lb-actions">
            <button className="lb-btn" onClick={() => setPending(null)}>Cancel</button>
            <button className="lb-btn lb-btn--primary" onClick={() => applyRatio(pending)}>Change to {pending}</button>
          </div>
        </Dialog>
      )}
    </div>
  )
}

// ---- The page ----------------------------------------------------------------------------------

export default function Bible() {
  const { b, pid } = useOutletContext<Ctx>()
  const canEditFormat = canEditBibleArea(b, 'format')
  const def = SECTIONS.find((s) => s.path === 'bible')!
  const st = navState(b, def)
  const frames = useFrames(pid)
  const ratio = b.project.aspect_ratio ?? '16:9'
  const formatQ = useBibleFormat(pid, !st.locked)
  // the mood board has its own page now (Mood board); the Project bible holds the format
  const pdf = useReportDownload(bibleFileName(b.project.name), () => buildBiblePdf({ project: b.project.name, ratio, format: formatQ.data ?? null, items: [], withMoodboard: false }))
  return (
    <>
      <PageHeader title="Project bible"
        info={st.locked ? undefined : <span>Format</span>}
        menu={st.locked || !canDownload(b, 'bible') ? undefined : [{ label: 'Download Project bible PDF', icon: 'download', onClick: () => void pdf.go() }]} />
      {st.locked ? (
        <EmptyState title="The Project bible is not open to your team">The admin can change this in Team and access.</EmptyState>
      ) : (
        <>
          <OwnerLine b={b} pid={pid} area="format" />
          <FormatTab pid={pid} ratio={ratio} canEdit={canEditFormat} hasFrames={frames.isLoading || (frames.data?.size ?? 0) > 0} />
        </>
      )}
    </>
  )
}
