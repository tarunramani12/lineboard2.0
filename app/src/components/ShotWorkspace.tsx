import { useRef, useState } from 'react'
import { Dialog } from './ui'
import { FrameEditor } from './FrameEditor'
import { ShotForm, type ShotFormProps } from './ShotForm'
import type { Frame } from '../lib/storyboard'
import type { Scene } from '../lib/types'
import type { Shot } from '../lib/shots'
import { LookTab, NeedsTab, PeopleTab, WhereTab, useShotContext, type ContextTab } from './ShotContext'

/**
 * The one dialog of a shot: Details (the shot's fields) and Frame (its storyboard picture) as two tabs.
 * Both are mounted and one is hidden, so what was typed or drawn survives a switch. A save in either closes the dialog,
 * as each used to. Closing it any other way goes through the frame editor, which gives back pictures uploaded and not kept.
 */
export function ShotWorkspace({ tab: first, frame, urls, ratio, usedByOthers, capBytes, showUsage, canEditFrame, pid, ...form }: ShotFormProps & {
  tab: 'details' | 'frame' | ContextTab
  frame: Frame | undefined; urls: Map<string, string> | undefined; ratio: string
  usedByOthers: number; capBytes: number; showUsage: boolean; canEditFrame: boolean; pid: string
}) {
  const [tab, setTab] = useState(first)
  const closeFrame = useRef<(() => void) | null>(null)
  const shot: Shot | null = form.shot
  const scene: Scene = form.scene
  const close = () => { if (closeFrame.current) closeFrame.current(); else form.onClose() }
  const title = shot ? 'Shot' : 'New shot'
  const sc = useShotContext(scene, shot)
  const TABS: [ContextTab, string][] = [['people', 'People'], ['where', 'Where and when'], ['needs', 'Needs'], ['look', 'Look']]
  return (
    <Dialog bare wide title={title} onClose={close}>
      <div className="lb-seg lb-seg--scroll" role="group" aria-label="Part of the shot">
        <button type="button" aria-pressed={tab === 'details'} aria-current={tab === 'details' ? 'true' : undefined} onClick={() => setTab('details')}>Details</button>
        <button type="button" aria-pressed={tab === 'frame'} aria-current={tab === 'frame' ? 'true' : undefined} disabled={!shot} onClick={() => setTab('frame')}>Frame</button>
        {TABS.filter(([k]) => sc.visible[k]).map(([k, label]) => (
          <button key={k} type="button" aria-pressed={tab === k} aria-current={tab === k ? 'true' : undefined} onClick={() => setTab(k)}>{label}{sc.counts[k] > 0 ? ` ${sc.counts[k]}` : ''}</button>
        ))}
      </div>
      <div className="lb-tabbody" hidden={tab !== 'details'}>
        <ShotForm {...form} onClose={close} />
      </div>
      {tab === 'people' && <div className="lb-tabbody"><PeopleTab s={sc} /></div>}
      {tab === 'where' && <div className="lb-tabbody"><WhereTab s={sc} /></div>}
      {tab === 'needs' && <div className="lb-tabbody"><NeedsTab s={sc} /></div>}
      {tab === 'look' && <div className="lb-tabbody"><LookTab s={sc} /></div>}
      <div className="lb-tabbody" hidden={tab !== 'frame'}>
        {shot
          ? <FrameEditor shot={shot} scene={scene} frame={frame} canEdit={canEditFrame} urls={urls} usedByOthers={usedByOthers} capBytes={capBytes} showUsage={showUsage}
              pid={pid} ratio={ratio} onClose={form.onClose} onSaved={form.onSaved} closeRef={closeFrame} />
          : <p className="lb-caption">Save the shot first, then add its frame here.</p>}
      </div>
    </Dialog>
  )
}
