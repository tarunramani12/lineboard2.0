import type { PointerEvent as ReactPointerEvent, ReactNode } from 'react'
import { Badge, Icon, rowOpen } from './ui'
import { timeText, type Shot } from '../lib/shots'

/**
 * One shot in the Storyboard view: a large frame with the shot's number, description and status under it.
 * Tapping opens the frame; the card can be dragged (or moved with the arrows) like a row in the Shots view.
 */
export function ShotCard({ shot, sceneId, label, editable, reorder, first, last, dragging, dropClass, thumb, status, onOpen, onArm, onGrip, onMove }: {
  shot: Shot; sceneId: string; label: string; editable: boolean; reorder: boolean; first: boolean; last: boolean
  dragging: boolean; dropClass: string; thumb: ReactNode; status: ReactNode
  onOpen: (tab?: 'details' | 'frame') => void
  onArm: (e: ReactPointerEvent<HTMLElement>) => void
  onGrip: (e: ReactPointerEvent<HTMLButtonElement>) => void
  onMove: (dir: -1 | 1) => void
}) {
  return (
    <div data-shot={shot.id} data-scene={sceneId}
      className={'lb-sbcard is-click' + (shot.status === 'dropped' ? ' is-dropped' : '') + (editable ? '' : ' is-other') + (dragging ? ' is-dragging' : '') + dropClass}
      {...rowOpen(() => onOpen('frame'))} onPointerDown={onArm}>
      <button type="button" className="lb-shotthumb" aria-label={`Open the frame for shot ${label}`} onClick={() => onOpen('frame')}>{thumb}</button>
      <div className="lb-sbcap">
        <span className="lb-sbline"><span className="lb-shotno">{label}</span>{status}</span>
        <button type="button" className="lb-sbdesc" onClick={() => onOpen('details')}>
          {shot.description || <span className="lb-muted">No description</span>}
          {shot.silent && <Badge kind="plain">Silent</Badge>}
        </button>
        <span className="lb-sbline lb-caption">
          {shot.minutes != null && <span className="lb-shottime">{timeText(shot.minutes)}</span>}
          {!editable ? <span className="lb-shotteam" title="Read only"><Icon name="lock" /> Read only</span> : <span />}
          {reorder && (
            <span className="lb-shottools">
              <button type="button" className="lb-btn lb-btn--sm lb-btn--quiet lb-grip" aria-label={`Drag shot ${label} to a new place`} title="Drag to reorder" onPointerDown={onGrip}><span aria-hidden="true">⋮⋮</span></button>
              <button type="button" className="lb-btn lb-btn--sm lb-btn--quiet" aria-label={`Move shot ${label} earlier`} disabled={first} onClick={() => onMove(-1)}>←</button>
              <button type="button" className="lb-btn lb-btn--sm lb-btn--quiet" aria-label={`Move shot ${label} later`} disabled={last} onClick={() => onMove(1)}>→</button>
            </span>
          )}
        </span>
      </div>
    </div>
  )
}
