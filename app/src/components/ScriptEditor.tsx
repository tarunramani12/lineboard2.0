import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { useQueryClient } from '@tanstack/react-query'
import { Banner, Dialog, Icon } from './ui'
import { friendlyError } from '../lib/errors'
import { looksLikeHeading, ELEMENT_LABELS, type Element, type ElementKind } from '../lib/fountain'
import { acquireLock, placeAfter, releaseLock, revisionLabel, saveSceneText, type SceneText } from '../lib/script'
import { supabase } from '../lib/supabase'
import { ZOOM_STEPS, type ZoomValue } from '../lib/zoom'
import { KIND_LETTER, LINE_KINDS, cycleKind, insertAfter, isChanged, nextKind, pasteLines, removeLine, toElements, toLines, type Line } from '../lib/writer'
import type { Scene } from '../lib/types'

/** Holds on scenes are given back a moment after the editor closes, so a quick reopen does not lose them. */
const pendingRelease = new Map<string, ReturnType<typeof setTimeout>>()

export interface ScriptEditorProps {
  scene: Scene | null            // null = a new scene
  after: string | null           // for a new scene: the scene it follows (null = at the end)
  scenes: Scene[]
  locked: boolean
  revisionNo: number
  pid: string
  initial: SceneText | undefined
  zoom: { value: ZoomValue; percent: number; setValue: (v: ZoomValue) => void }
  onDone: (changed: boolean) => void
}

/**
 * A text box that grows with its text, so a line never scrolls inside itself. The height is measured again whenever anything that changes
 * how the text wraps changes: the text, the zoom (`z`), the box's own width, the font finishing loading, or the screen turning.
 */
function AutoText({ value, onChange, className, innerRef, z, ...rest }: {
  value: string; onChange: (v: string) => void; className: string; innerRef: (el: HTMLTextAreaElement | null) => void; z: number
} & Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, 'value' | 'onChange' | 'className'>) {
  const el = useRef<HTMLTextAreaElement | null>(null)
  const fit = useCallback(() => {
    const t = el.current
    if (!t) return
    t.style.height = 'auto'
    t.style.height = (t.scrollHeight + 1) + 'px'   // +1 so a fractional zoom never shaves the last line
  }, [])
  useLayoutEffect(fit, [value, z, fit])
  // Zoom changes the letter size after layout settles; measure once more on the next frame.
  useEffect(() => { const id = requestAnimationFrame(fit); return () => cancelAnimationFrame(id) }, [z, value, fit])
  useEffect(() => {
    const t = el.current
    let width = t?.clientWidth ?? 0
    const ro = typeof ResizeObserver === 'undefined' || !t ? null : new ResizeObserver(() => {
      if (t.clientWidth !== width) { width = t.clientWidth; fit() }   // only a width change; setting the height must not loop
    })
    ro?.observe(t!)
    const fonts = (document as Document & { fonts?: FontFaceSet }).fonts
    void fonts?.ready.then(fit)
    fonts?.addEventListener?.('loadingdone', fit)
    window.addEventListener('resize', fit)
    window.addEventListener('orientationchange', fit)
    return () => {
      ro?.disconnect()
      fonts?.removeEventListener?.('loadingdone', fit)
      window.removeEventListener('resize', fit)
      window.removeEventListener('orientationchange', fit)
    }
  }, [fit])
  return <textarea {...rest} ref={(n) => { el.current = n; innerRef(n) }} className={className} rows={1} value={value} onChange={(e) => onChange(e.target.value)} />
}

/**
 * Script editing mode: the scene fills the whole screen as a page, like a word processor. Nothing else is on screen (no header, section
 * list or bottom bar). The scene is always shown the way it reads; each line has a small button at its right end to choose what kind
 * of line it is. Save scene and the X are at the top right, the zoom pill at the bottom right. One scene at a time.
 */
export function ScriptEditor({ scene, after, scenes, locked, revisionNo, pid, initial, zoom, onDone }: ScriptEditorProps) {
  const qc = useQueryClient()
  const start = useMemo(() => ({ elements: (initial?.elements ?? []) as Element[], heading: scene?.heading ?? '' }), [initial, scene])
  const [heading, setHeading] = useState(start.heading)
  const [lines, setLines] = useState<Line[]>(() => toLines(start.elements))
  const [rev, setRev] = useState(initial?.rev ?? 0)
  const [error, setError] = useState<string | null>(null)
  const [lost, setLost] = useState(false)
  const [busy, setBusy] = useState(false)
  const [confirmClose, setConfirmClose] = useState(false)
  const [menu, setMenu] = useState<string | null>(null)
  const [zoomOpen, setZoomOpen] = useState(false)
  const [numberText, setNumberText] = useState(scene?.display_number ?? '')
  const refs = useRef(new Map<string, HTMLTextAreaElement>())
  const headingRef = useRef<HTMLTextAreaElement | null>(null)
  const [focusId, setFocusId] = useState<{ id: string; at: 'start' | 'end' } | null>(null)
  const sceneId = scene?.id

  const changed = isChanged(lines, heading, start)
  const extraHeading = lines.some((l) => l.text.split('\n').some((t) => looksLikeHeading(t)))

  // the page owns the screen: nothing behind it scrolls
  useEffect(() => {
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = prev }
  }, [])

  // start with the cursor where writing happens: the heading of a new scene, otherwise the empty line at the end
  useEffect(() => {
    if (!scene) headingRef.current?.focus()
    else { const last = lines[lines.length - 1]; setFocusId({ id: last.id, at: 'end' }) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => {
    if (!focusId) return
    const t = refs.current.get(focusId.id)
    if (t) { t.focus(); const p = focusId.at === 'start' ? 0 : t.value.length; t.setSelectionRange(p, p) }
    setFocusId(null)
  }, [focusId])

  // keep the hold on the scene alive while the editor is open, and let go when it closes
  useEffect(() => {
    if (!sceneId) return
    const p = pendingRelease.get(sceneId)
    if (p) { clearTimeout(p); pendingRelease.delete(sceneId) }
    const t = setInterval(async () => {
      try { const r = await acquireLock(sceneId); setLost(!r.mine) } catch { setLost(true) }
    }, 45_000)
    return () => {
      clearInterval(t)
      pendingRelease.set(sceneId, setTimeout(() => { pendingRelease.delete(sceneId); void releaseLock(sceneId) }, 400))
    }
  }, [sceneId])

  function requestClose() {
    if (menu) { setMenu(null); return }
    if (changed && !busy) { setConfirmClose(true); return }
    onDone(false)
  }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !confirmClose) { e.preventDefault(); requestClose() } }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  })
  useEffect(() => {
    if (!menu) return
    const down = (e: PointerEvent) => { if (!(e.target as HTMLElement).closest('[data-linemenu]')) setMenu(null) }
    document.addEventListener('pointerdown', down)
    return () => document.removeEventListener('pointerdown', down)
  }, [menu])

  const setText = (id: string, text: string) => setLines((ls) => ls.map((l) => (l.id === id ? { ...l, text } : l)))
  const setKind = (id: string, kind: ElementKind) => setLines((ls) => ls.map((l) => (l.id === id ? { ...l, kind } : l)))

  function onKeyDown(e: ReactKeyboardEvent<HTMLTextAreaElement>, l: Line, index: number) {
    const t = e.currentTarget
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      if (l.text.trim() === '' && l.kind !== 'action') { setKind(l.id, 'action'); return }
      const before = t.value.slice(0, t.selectionStart), rest = t.value.slice(t.selectionEnd)
      const made = insertAfter(lines.map((x) => (x.id === l.id ? { ...x, text: before } : x)), l.id, nextKind(l.kind), rest)
      setLines(made.lines); setFocusId({ id: made.id, at: 'start' })
    } else if (e.key === 'Tab') {
      e.preventDefault(); setKind(l.id, cycleKind(l.kind, e.shiftKey ? -1 : 1))
    } else if (e.key === 'Backspace' && t.selectionStart === 0 && t.selectionEnd === 0 && l.text === '') {
      const r = removeLine(lines, l.id)
      if (r.focus) { e.preventDefault(); setLines(r.lines); setFocusId({ id: r.focus, at: 'end' }) }
    } else if (e.key === 'ArrowUp' && t.selectionStart === 0 && index > 0) {
      e.preventDefault(); setFocusId({ id: lines[index - 1].id, at: 'end' })
    } else if (e.key === 'ArrowDown' && t.selectionStart === t.value.length && index < lines.length - 1) {
      e.preventDefault(); setFocusId({ id: lines[index + 1].id, at: 'start' })
    }
  }
  function onPaste(e: React.ClipboardEvent<HTMLTextAreaElement>, l: Line) {
    const r = pasteLines(lines, l.id, e.clipboardData.getData('text'))
    if (r) { e.preventDefault(); setLines(r.lines); setFocusId({ id: r.focus, at: 'end' }) }
  }

  async function changeNumber() {
    if (!scene || !numberText.trim() || numberText.trim() === scene.display_number) return
    setBusy(true); setError(null)
    const { error: e } = await supabase.from('scenes').update({ display_number: numberText.trim() }).eq('id', scene.id)
    setBusy(false)
    if (e) setError(friendlyError(e)); else void qc.invalidateQueries({ queryKey: ['scenes', pid] })
  }
  async function retake() {
    if (!sceneId) return
    try { const r = await acquireLock(sceneId); setLost(!r.mine); if (r.mine) setError(null) } catch (e) { setError(friendlyError(e)) }
  }
  async function loadLatest() {
    if (!sceneId) return
    const [t, s] = await Promise.all([
      supabase.from('scene_text').select('elements, rev').eq('scene_id', sceneId).maybeSingle(),
      supabase.from('scenes').select('heading').eq('id', sceneId).single(),
    ])
    setLines(toLines((t.data?.elements as Element[]) ?? [])); setRev(t.data?.rev ?? 0)
    if (s.data) setHeading(s.data.heading)
    setError(null)
  }
  async function save(): Promise<boolean> {
    setBusy(true); setError(null)
    try {
      const h = heading.trim().toUpperCase()
      let id = sceneId
      let expected = rev
      if (!id) {
        const place = placeAfter(scenes, after)
        if (place.renumber) await Promise.all(scenes.map((s, i) => supabase.from('scenes').update({ sort_order: (i + 1) * 10 }).eq('id', s.id)))
        const sort = place.renumber ? (scenes.findIndex((s) => s.id === after) + 1) * 10 + 5 : place.sort_order
        // No number is sent: the database leaves it blank before the lock and gives it one after.
        const ins = await supabase.from('scenes').insert({ project_id: pid, heading: h, sort_order: sort }).select('id').single()
        if (ins.error) throw ins.error
        id = ins.data.id as string
        expected = 0
        const r = await acquireLock(id)
        if (!r.mine) throw new Error('lock_lost')
      }
      await saveSceneText(id, h, toElements(lines), expected)
      if (!sceneId) await releaseLock(id)
      onDone(true)
      return true
    } catch (e) {
      if (/lock_lost/.test(String((e as { message?: string })?.message))) setLost(true)
      setError(friendlyError(e))
      return false
    } finally { setBusy(false) }
  }

  const canSave = !busy && !lost && (scene ? true : heading.trim() !== '')
  const z = zoom.percent / 100
  const label = scene ? `Scene ${scene.display_number ?? scenes.findIndex((x) => x.id === scene.id) + 1}` : 'New scene'

  return createPortal(
    <div className="lb-se" role="dialog" aria-modal="true" aria-label="Script editing mode">
      <div className="lb-se-top">
        <span className="lb-se-label"><b>Script editing mode</b> · {label}{locked ? ` · marked in the ${revisionLabel(revisionNo)} revision` : ''}</span>
        {scene && scene.display_number !== null && !locked && (
          <span className="lb-se-number">
            <label htmlFor="se-number">Number</label>
            <input id="se-number" className="lb-input" value={numberText} onChange={(e) => setNumberText(e.target.value)} />
            <button type="button" className="lb-btn lb-btn--sm" disabled={busy || !numberText.trim() || numberText.trim() === scene.display_number} onClick={() => void changeNumber()}>Change</button>
          </span>
        )}
        <span className="lb-se-grow" />
        <button type="button" className="lb-btn lb-btn--primary" disabled={!canSave || !changed} onClick={() => void save()}>{busy ? 'Saving' : 'Save scene'}</button>
        <button type="button" className="lb-btn lb-btn--icon" aria-label="Close script editing mode" title="Close" onClick={requestClose}><Icon name="cross" /></button>
      </div>
      {(extraHeading || lost || error) && (
        <div className="lb-se-notes">
          {extraHeading && <Banner lead="Another scene heading?">A scene is written on its own. Save this one, then use the add scene button for the next.</Banner>}
          {lost && <Banner kind="alert" lead="You lost this scene" action={<button className="lb-btn lb-btn--sm" onClick={retake}>Take it back</button>}>Your hold ran out or someone else took it. Your text is still here.</Banner>}
          {error && (
            <p className="lb-error" role="alert">{error}{' '}
              {/another scene|saved this scene/i.test(error) && <button type="button" className="lb-btn lb-btn--sm" onClick={loadLatest}>Load the latest version</button>}
            </p>
          )}
        </div>
      )}
      <div className="lb-se-scroll">
        <div className="lb-se-page" style={{ '--z': z } as React.CSSProperties}>
          <AutoText z={z} innerRef={(n) => { headingRef.current = n }} className="lb-se-text lb-se-heading" value={heading} aria-label="Scene heading" placeholder="INT. KITCHEN - DAY" spellCheck={false}
            onChange={setHeading} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); setFocusId({ id: lines[0].id, at: 'start' }) } }} />
          {lines.map((l, i) => (
            <div key={l.id} className={'lb-se-line lb-se-line--' + l.kind}>
              <AutoText z={z} innerRef={(n) => { if (n) refs.current.set(l.id, n); else refs.current.delete(l.id) }} className="lb-se-text" value={l.text} spellCheck
                aria-label={`${ELEMENT_LABELS[l.kind]} line`} placeholder={i === lines.length - 1 ? 'Write here' : ''}
                onChange={(v) => setText(l.id, v)} onKeyDown={(e) => onKeyDown(e, l, i)} onPaste={(e) => onPaste(e, l)} />
              <span className="lb-se-kind" data-linemenu>
                <button type="button" className="lb-se-kindbtn" aria-haspopup="menu" aria-expanded={menu === l.id} aria-label={`Line kind: ${ELEMENT_LABELS[l.kind]}. Change it`}
                  title={ELEMENT_LABELS[l.kind]} onClick={() => setMenu(menu === l.id ? null : l.id)}>{KIND_LETTER[l.kind]}</button>
                {menu === l.id && (
                  <div className="lb-se-menu" role="menu">
                    {LINE_KINDS.map((k) => (
                      <button key={k} type="button" role="menuitemradio" aria-checked={k === l.kind} className={k === l.kind ? 'is-on' : ''}
                        onClick={() => { setKind(l.id, k); setMenu(null); setFocusId({ id: l.id, at: 'end' }) }}>{ELEMENT_LABELS[k]}{k === l.kind && <Icon name="check" />}</button>
                    ))}
                    <hr />
                    <button type="button" role="menuitem" className="is-danger" disabled={lines.length <= 1}
                      onClick={() => { const r = removeLine(lines, l.id); setMenu(null); if (r.focus) { setLines(r.lines); setFocusId({ id: r.focus, at: 'end' }) } }}>Delete this line</button>
                  </div>
                )}
              </span>
            </div>
          ))}
        </div>
      </div>
      <div className="lb-se-zoom">
        {zoomOpen && (
          <div className="lb-zoom-menu" role="listbox" aria-label="Zoom level">
            {[...ZOOM_STEPS].reverse().map((s) => (
              <button key={s} type="button" role="option" aria-selected={zoom.value === s} className={zoom.value === s ? 'is-on' : ''} onClick={() => { zoom.setValue(s); setZoomOpen(false) }}>{s}%</button>
            ))}
            <button type="button" role="option" aria-selected={zoom.value === 'fit'} className={zoom.value === 'fit' ? 'is-on' : ''} onClick={() => { zoom.setValue('fit'); setZoomOpen(false) }}>Fit width</button>
          </div>
        )}
        <button type="button" className="lb-zoom-pill" aria-haspopup="listbox" aria-expanded={zoomOpen} aria-label={`Zoom ${zoom.percent} percent`} title="Zoom (Ctrl or Cmd and plus or minus)" onClick={() => setZoomOpen((v) => !v)}>{zoom.percent}%</button>
      </div>
      {confirmClose && (
        <Dialog title="Close script editing mode?" onClose={() => setConfirmClose(false)}>
          <p>This scene has changes you have not saved.</p>
          {error && <p className="lb-error" role="alert">{error}</p>}
          <div className="lb-actions">
            <button className="lb-btn" onClick={() => setConfirmClose(false)}>Keep writing</button>
            <button className="lb-btn lb-btn--danger" onClick={() => onDone(false)}>Discard changes</button>
            <button className="lb-btn lb-btn--primary" disabled={!canSave} onClick={async () => { if (await save()) setConfirmClose(false) }}>Save scene</button>
          </div>
        </Dialog>
      )}
    </div>,
    document.body,
  )
}
