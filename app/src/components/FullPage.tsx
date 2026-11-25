import { useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Dialog, Icon } from './ui'

/**
 * A whole-page editor, the same frame as the script editing mode: a bar at the top with a label, the page's own buttons
 * (Save and so on) and a close cross at the top right, then the work area. When `dirty`, closing asks first.
 * `onDiscard` runs when the person closes without saving (give back files uploaded in the session, then leave).
 */
export function FullPage({ label, actions, notes, dirty, onDiscard, onSave, children }: {
  label: ReactNode; actions?: ReactNode; notes?: ReactNode; dirty?: boolean; onDiscard: () => void
  /** Offered in the unsaved-changes question; returns true when the save worked. */
  onSave?: () => Promise<boolean>; children: ReactNode
}) {
  const [ask, setAsk] = useState(false)
  const [busy, setBusy] = useState(false)
  const requestClose = () => { if (dirty) setAsk(true); else onDiscard() }
  return createPortal(
    <div className="lb-se" role="dialog" aria-modal="true" aria-label="Editor">
      <div className="lb-se-top">
        <span className="lb-se-label">{label}</span>
        <span className="lb-se-grow" />
        {actions}
        <button type="button" className="lb-btn lb-btn--icon" aria-label="Close" title="Close" onClick={requestClose}><Icon name="cross" /></button>
      </div>
      {notes && <div className="lb-se-notes">{notes}</div>}
      <div className="lb-se-scroll"><div className="lb-fp-body">{children}</div></div>
      {ask && (
        <Dialog title="Close without saving?" onClose={() => setAsk(false)}>
          <p>You have changes that are not saved.</p>
          <div className="lb-actions">
            <button className="lb-btn" onClick={() => setAsk(false)}>Keep working</button>
            <button className="lb-btn lb-btn--danger" onClick={onDiscard}>Discard changes</button>
            {onSave && <button className="lb-btn lb-btn--primary" disabled={busy} onClick={async () => { setBusy(true); const ok = await onSave(); setBusy(false); if (ok) setAsk(false) }}>{busy ? 'Saving' : 'Save'}</button>}
          </div>
        </Dialog>
      )}
    </div>,
    document.body,
  )
}
