import { useMemo, useState } from 'react'
import { Choice, Dialog } from './ui'
import { friendlyError } from '../lib/errors'
import { copyOfShot, emptyDayShot, type DayShot, type DayShotDraft } from '../lib/dayShots'
import { LENSES, MOVEMENTS, SHOT_TYPES, SIZES, TIME_OPTIONS, parseMinutes, shotLabel, sizeName, timeText, type Shot } from '../lib/shots'
import { supabase } from '../lib/supabase'
import type { Scene } from '../lib/types'

const errText = (e: unknown) => (e instanceof Error && !('code' in e) ? e.message : friendlyError(e))
const NEW = '__new'

export type DayShotMode =
  | { kind: 'pickup'; parent: Shot }                 // a pickup of this shot
  | { kind: 'extra' }                                // an extra shot from any scene
  | { kind: 'edit'; shot: DayShot; number: string }  // open a pickup or extra shot that exists

/**
 * Add or edit a pickup or an extra shot of one shoot day. A pickup copies its parent shot and needs a text after the number.
 * An extra shot picks a scene of the script, then a shot of it or Add new (a number typed by the editor and a description).
 */
export function DayShotDialog({ mode, pid, dayId, scenes, shots, position, editable, parentNumber, onClose, onSaved }: {
  mode: DayShotMode; pid: string; dayId: string; scenes: Scene[]; shots: Shot[]; position: number; editable: boolean
  /** The number of a shot as shown on the call sheet (for example 3-2). */
  parentNumber: (s: Shot) => string
  onClose: () => void; onSaved: () => void
}) {
  const existing = mode.kind === 'edit' ? mode.shot : null
  const [sceneId, setSceneId] = useState(existing?.scene_id ?? (mode.kind === 'pickup' ? mode.parent.scene_id : ''))
  const [pick, setPick] = useState<string>(existing ? existing.parent_shot_id ?? NEW : mode.kind === 'pickup' ? mode.parent.id : '')
  const parent = existing ? shots.find((s) => s.id === existing.parent_shot_id) : mode.kind === 'pickup' ? mode.parent : shots.find((s) => s.id === pick)
  const isPickup = existing ? existing.kind === 'pickup' : Boolean(parent)
  const [label, setLabel] = useState(existing?.label ?? '')
  const [draft, setDraft] = useState<DayShotDraft>(() => (existing ? { description: existing.description, size: existing.size, shot_type: existing.shot_type, lens: existing.lens, movement: existing.movement, action: existing.action, silent: existing.silent, notes: existing.notes, minutes: existing.minutes } : mode.kind === 'pickup' ? copyOfShot(mode.parent) : emptyDayShot()))
  const [time, setTime] = useState(timeText(draft.minutes))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const ro = !editable || busy
  const set = <K extends keyof DayShotDraft>(k: K, v: DayShotDraft[K]) => setDraft((d) => ({ ...d, [k]: v }))
  const scene = scenes.find((s) => s.id === sceneId)
  const sceneShots = shots.filter((s) => s.scene_id === sceneId)
  const opts = (f: 'size' | 'shot_type' | 'lens' | 'movement', defaults: string[]) =>
    [...defaults, ...[...new Set(shots.map((x) => (f === 'size' ? sizeName(x[f]) : x[f])).filter((v) => v && !defaults.includes(v)))].sort()]
  const timeOptions = useMemo(() => [...new Set([...TIME_OPTIONS, ...shots.map((x) => x.minutes).filter((v): v is number => v != null)])].sort((a, z) => a - z).map(timeText), [shots])
  const title = existing ? 'Pickup or extra shot' : mode.kind === 'pickup' ? 'Add pickup' : 'Add extra shot for today'
  const numberText = existing ? mode.kind === 'edit' ? mode.number : '' : parent ? `${parentNumber(parent)}-${label.trim() || '…'}` : label.trim()
  const needsScene = !existing && mode.kind === 'extra'
  const canSave = Boolean(label.trim()) && Boolean(sceneId) && (isPickup || pick === NEW || Boolean(existing))

  // choosing a shot of the scene copies it (a pickup); Add new starts a shot of your own
  function choose(v: string) {
    setPick(v)
    const s = shots.find((x) => x.id === v)
    setDraft(s ? copyOfShot(s) : emptyDayShot()); setTime(timeText(s?.minutes ?? null))
  }

  async function save() {
    setBusy(true); setError(null)
    const minutes = time.trim() ? parseMinutes(time) : null
    if (time.trim() && minutes == null) { setError('Time to shoot: write minutes or hours, for example 45 min or 1 h 30.'); setBusy(false); return }
    const body = { ...draft, minutes, label: label.trim() }
    const { error: e } = existing
      ? await supabase.from('day_shots').update(body).eq('id', existing.id)
      : await supabase.from('day_shots').insert({ project_id: pid, day_id: dayId, scene_id: sceneId, parent_shot_id: parent?.id ?? null, kind: parent ? 'pickup' : 'extra', position, ...body })
    setBusy(false)
    if (e) { setError(errText(e)); return }
    onSaved(); onClose()
  }
  async function remove() {
    if (!existing) return
    setBusy(true); setError(null)
    const { data, error: e } = await supabase.from('day_shots').delete().eq('id', existing.id).select('id')
    setBusy(false)
    if (e) { setError(errText(e)); return }
    if (!data?.length) { setError('You do not have permission to do that.'); return }
    onSaved(); onClose()
  }

  return (
    <Dialog title={title} onClose={() => { if (!busy) onClose() }} wide>
      <div className="lb-stack">
        <p className="lb-caption">
          {existing ? (editable ? 'You can change this shot until the day is wrapped.' : 'This day is wrapped or you cannot change it, so the shot is read only.')
            : mode.kind === 'pickup' ? 'Only for this day. It copies the shot; change what is different. It is not added to the Shots list and no shot number changes.'
              : 'Only for this day. It can come from any scene of the script. It is not added to the Shots list and no shot number changes.'}
        </p>
        {needsScene && (
          <>
            <div className="lb-field"><label htmlFor="ds-scene">Scene</label>
              <select id="ds-scene" className="lb-input" value={sceneId} disabled={busy} onChange={(e) => { setSceneId(e.target.value); setPick(''); setDraft(emptyDayShot()); setTime('') }}>
                <option value="">Choose a scene</option>
                {scenes.map((s, i) => <option key={s.id} value={s.id}>{`${s.display_number ?? i + 1}  ${s.heading || 'No heading'}`}</option>)}
              </select></div>
            {sceneId && (
              <div className="lb-field"><label htmlFor="ds-shot">Shot</label>
                <select id="ds-shot" className="lb-input" value={pick} disabled={busy} onChange={(e) => choose(e.target.value)}>
                  <option value="">Choose a shot</option>
                  {sceneShots.map((s, n) => <option key={s.id} value={s.id}>{scene ? shotLabel(scene, scenes.indexOf(scene), n + 1) : ''}{s.description ? `  ${s.description.slice(0, 40)}` : ''}</option>)}
                  <option value={NEW}>Add new</option>
                </select>
                <span className="lb-caption">{pick && pick !== NEW ? 'The shot is copied. Add the text for its number below.' : pick === NEW ? 'A new shot: type its number and describe it.' : ''}</span></div>
            )}
          </>
        )}
        {(existing || mode.kind === 'pickup' || pick) && (
          <>
            <div className="lb-field"><label htmlFor="ds-label">{isPickup ? 'Text after the number (required)' : 'Shot number (required)'}</label>
              <input id="ds-label" className="lb-input lb-fill" value={label} maxLength={40} disabled={ro} autoFocus={!existing} placeholder={isPickup ? 'for example hand insert' : 'for example 12X'} onChange={(e) => setLabel(e.target.value)} />
              <span className="lb-caption">Shown as <b>{numberText || '…'}</b></span></div>
            <div className="lb-field"><label htmlFor="ds-desc">Description</label>
              <textarea id="ds-desc" className="lb-input lb-textarea" rows={3} maxLength={2000} value={draft.description} disabled={ro} onChange={(e) => set('description', e.target.value)} /></div>
            <div className="lb-field"><label htmlFor="ds-size">Shot size</label><Choice id="ds-size" value={sizeName(draft.size)} onChange={(v) => set('size', v)} options={opts('size', SIZES)} disabled={ro} noun="shot size" /></div>
            <div className="lb-field"><label htmlFor="ds-type">Shot type</label><Choice id="ds-type" value={draft.shot_type} onChange={(v) => set('shot_type', v)} options={opts('shot_type', SHOT_TYPES)} disabled={ro} noun="shot type" /></div>
            <div className="lb-field"><label htmlFor="ds-lens">Lens</label><Choice id="ds-lens" value={draft.lens} onChange={(v) => set('lens', v)} options={opts('lens', LENSES)} disabled={ro} noun="lens" /></div>
            <div className="lb-field"><label htmlFor="ds-move">Movement</label><Choice id="ds-move" value={draft.movement} onChange={(v) => set('movement', v)} options={opts('movement', MOVEMENTS)} disabled={ro} noun="movement" /></div>
            <div className="lb-field"><label htmlFor="ds-time">Time to shoot</label>
              <input id="ds-time" className="lb-input" list="ds-times" value={time} disabled={ro} placeholder="for example 45 min" onChange={(e) => setTime(e.target.value)} />
              <datalist id="ds-times">{timeOptions.map((t) => <option key={t} value={t} />)}</datalist></div>
            <div className="lb-field"><label htmlFor="ds-action">Action</label>
              <textarea id="ds-action" className="lb-input lb-textarea" rows={2} maxLength={2000} value={draft.action} disabled={ro} onChange={(e) => set('action', e.target.value)} /></div>
            <label className="lb-row"><input type="checkbox" checked={draft.silent} disabled={ro} onChange={(e) => set('silent', e.target.checked)} /> Silent shot</label>
            <div className="lb-field"><label htmlFor="ds-notes">Notes</label>
              <textarea id="ds-notes" className="lb-input lb-textarea" rows={2} maxLength={2000} value={draft.notes} disabled={ro} onChange={(e) => set('notes', e.target.value)} /></div>
          </>
        )}
        {error && <p className="lb-error" role="alert">{error}</p>}
        {confirmDelete ? (
          <div className="lb-banner" role="alert"><span>Delete {numberText}? It goes from the call sheet, the progress report and the camera report list. Takes already logged stay in the camera report.</span>
            <span className="lb-row"><button className="lb-btn" disabled={busy} onClick={() => setConfirmDelete(false)}>Keep it</button><button className="lb-btn lb-btn--danger" disabled={busy} onClick={() => void remove()}>{busy ? 'Deleting' : 'Delete'}</button></span></div>
        ) : (
          <div className="lb-actions">
            {existing && editable && <button className="lb-btn lb-btn--danger" disabled={busy} onClick={() => setConfirmDelete(true)}>Delete</button>}
            <button className="lb-btn" disabled={busy} onClick={onClose}>{editable ? 'Cancel' : 'Close'}</button>
            {editable && <button className="lb-btn lb-btn--primary" disabled={busy || !canSave} onClick={() => void save()}>{busy ? 'Saving' : existing ? 'Save' : 'Add to today'}</button>}
          </div>
        )}
      </div>
    </Dialog>
  )
}
