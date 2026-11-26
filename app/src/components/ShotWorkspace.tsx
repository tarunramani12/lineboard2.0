import { useState } from 'react'
import { Dialog, useOnline } from './ui'
import { FrameEditor } from './FrameEditor'
import { FrameThumb } from './FrameThumb'
import { ShotForm, type ShotFormProps } from './ShotForm'
import { ShotLighting } from './ShotLighting'
import type { Frame } from '../lib/storyboard'
import type { Scene } from '../lib/types'
import type { Shot } from '../lib/shots'
import { CameraTab, ContinuityTab, LightingTab, LookTab, MakeupTab, NeedsTab, PeopleTab, WhereTab, useShotContext, type ContextTab } from './ShotContext'

/**
 * The one dialog of a shot. Details holds the shot's fields with its storyboard frame and the scene's lighting diagram under the description;
 * the other tabs show what each department has for the scene (read only, with an Edit button for people who may edit that department).
 * The window keeps one size on every tab. Edit beside the frame (or a diagram) opens it on a full page; closing that comes back to this window.
 */
export function ShotWorkspace({ tab: first, frame, urls, ratio, usedByOthers, capBytes, showUsage, canEditFrame: canEditFrame0, pid, readOnly, ...form }: ShotFormProps & {
  tab: 'details' | 'frame' | ContextTab
  frame: Frame | undefined; urls: Map<string, string> | undefined; ratio: string
  usedByOthers: number; capBytes: number; showUsage: boolean; canEditFrame: boolean; pid: string
}) {
  const [tab, setTab] = useState<'details' | ContextTab>(first === 'frame' ? 'details' : first)
  const [frameOpen, setFrameOpen] = useState(first === 'frame' && Boolean(form.shot))
  const [lightOpen, setLightOpen] = useState(false)
  const online = useOnline()
  const shot: Shot | null = form.shot
  const scene: Scene = form.scene
  const title = shot ? 'Shot' : 'New shot'
  const canEditFrame = canEditFrame0 && !readOnly
  const sc = useShotContext(scene, shot, readOnly)
  // Continuity comes right after Details (owner, 2026-11-22).
  const TABS: [ContextTab, string][] = [['continuity', 'Continuity'], ['people', 'Cast'], ['makeup', 'Makeup and hair'], ['where', 'Where and when'], ['needs', 'Needs'], ['look', 'Moodboard'], ['camera', 'Camera'], ['lighting', 'Lighting']]
  const below = (
    <>
      {shot && (
        <div className="lb-field">
          <span className="lb-label">Storyboard frame</span>
          <div className="lb-shotframe">
            <FrameThumb frame={frame} urls={urls} offline={!online} ratio={ratio} />
            {(canEditFrame || frame) && <button type="button" className={'lb-btn lb-btn--sm' + (canEditFrame ? ' lb-btn--primary' : '')} onClick={() => setFrameOpen(true)}>{canEditFrame ? 'Edit' : 'View'}</button>}
          </div>
        </div>
      )}
      {shot && sc.seeLighting && (sc.diagrams.length > 0 || sc.edit.lighting) && <ShotLighting s={sc} onEditing={setLightOpen} />}
    </>
  )
  return (
    <>
    <Dialog bare wide fixed title={title} onClose={form.onClose} hidden={frameOpen || lightOpen}>
      <div className="lb-seg lb-seg--scroll" role="group" aria-label="Part of the shot">
        <button type="button" aria-pressed={tab === 'details'} aria-current={tab === 'details' ? 'true' : undefined} onClick={() => setTab('details')}>Details</button>
        {TABS.filter(([k]) => sc.visible[k]).map(([k, label]) => (
          <button key={k} type="button" aria-pressed={tab === k} aria-current={tab === k ? 'true' : undefined} onClick={() => setTab(k)}>{label}{sc.counts[k] > 0 ? ` ${sc.counts[k]}` : ''}</button>
        ))}
      </div>
      <div className="lb-tabbody" hidden={tab !== 'details'}>
        <ShotForm {...form} readOnly={readOnly} belowDescription={below} />
      </div>
      {tab === 'people' && <div className="lb-tabbody"><PeopleTab s={sc} /></div>}
      {tab === 'makeup' && <div className="lb-tabbody"><MakeupTab s={sc} /></div>}
      {tab === 'where' && <div className="lb-tabbody"><WhereTab s={sc} /></div>}
      {tab === 'needs' && <div className="lb-tabbody"><NeedsTab s={sc} /></div>}
      {tab === 'look' && <div className="lb-tabbody"><LookTab s={sc} /></div>}
      {tab === 'continuity' && <div className="lb-tabbody"><ContinuityTab s={sc} /></div>}
      {tab === 'camera' && <div className="lb-tabbody"><CameraTab s={sc} /></div>}
      {tab === 'lighting' && <div className="lb-tabbody"><LightingTab s={sc} onEditing={setLightOpen} /></div>}
    </Dialog>
    {frameOpen && shot && (
      <FrameEditor shot={shot} scene={scene} frame={frame} canEdit={canEditFrame} urls={urls} usedByOthers={usedByOthers} capBytes={capBytes} showUsage={showUsage}
        pid={pid} ratio={ratio} onClose={() => setFrameOpen(false)} onSaved={form.onSaved} />
    )}
    </>
  )
}
