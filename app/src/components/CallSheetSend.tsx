// The call sheets of one block. Each sheet is Editing (unlocked), Locked (ready to publish) or Published. The block's sheets can be locked and published
// together, and they are SENT (one email per person with every PDF) only when all of them are published.
import { useState } from 'react'
import { Dialog, Icon, LockButton } from './ui'
import { callSheetPdf } from '../lib/callsheetPdf'
import { useSendLog, useSendPreview, type CallSheet, type SheetSnapshot } from '../lib/callsheets'
import { kickEmail } from '../lib/email'
import { friendlyError } from '../lib/errors'
import type { ShootDay } from '../lib/schedule'
import { supabase } from '../lib/supabase'

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

const UNLOCK_NOTE = 'Unlocking takes a published call sheet back to editing. The crew cannot see it until it is locked and published again.'

export function CallSheetSend({ pid, block, days, sheets, nameOf, refresh, publishAll }: {
  pid: string; block: { id: string; name: string }; days: ShootDay[]
  sheets: Map<string, CallSheet>; nameOf: (uid: string | null) => string; refresh: () => void
  /** Publishes every locked sheet that is not published yet (the page builds each sheet's copy). */
  publishAll: () => Promise<void>
}) {
  const [open, setOpen] = useState(false)
  const [confirmUnlock, setConfirmUnlock] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const log = useSendLog(block.id, true)
  const preview = useSendPreview(block.id, open)

  const rows = days.map((d, i) => ({ day: d, no: i + 1, sheet: sheets.get(d.id) })).filter((r) => r.sheet)
  const total = rows.length
  const lockedCount = rows.filter((r) => r.sheet!.locked).length
  const publishedCount = rows.filter((r) => r.sheet!.rev_no > 0).length
  const allLocked = total > 0 && lockedCount === total
  const allPublished = total > 0 && publishedCount === total
  const noSheet = days.length - total

  async function setLock(lock: boolean) {
    setBusy('lock'); setError(null)
    const { error: e } = await supabase.rpc('set_block_sheets_locked', { sid: block.id, lock_it: lock })
    setBusy(null); setConfirmUnlock(false)
    if (e) setError(friendlyError(e)); else refresh()
  }
  async function doPublishAll() {
    setBusy('publish'); setError(null)
    try { await publishAll() } catch (e) { setError(friendlyError(e)) } finally { setBusy(null) }
  }

  async function send() {
    setBusy('send'); setError(null)
    const batch = crypto.randomUUID()
    const uploaded: string[] = []
    try {
      if (publishedCount < total) { setBusy('Publishing'); await publishAll() }
      // the published copies, read fresh (publishing may just have made some)
      const { data: copies, error: ce } = await supabase.from('call_sheet_revisions').select('sheet_id, snapshot, published_by, published_at').in('sheet_id', rows.map((r) => r.sheet!.id))
      if (ce) throw ce
      const copyOf = new Map((copies ?? []).map((c) => [c.sheet_id as string, c as { snapshot: SheetSnapshot; published_by: string | null; published_at: string }]))
      const files: { sheet_id: string; path: string }[] = []
      for (const [i, r] of rows.entries()) {
        setBusy(`PDF ${i + 1} of ${rows.length}`)
        const copy = copyOf.get(r.sheet!.id)
        if (!copy) throw new Error('A call sheet is not published.')
        const blob = await callSheetPdf(copy.snapshot, { size: 'a4', sentBy: nameOf(copy.published_by), sentAt: copy.published_at, locked: true })
        const path = `${pid}/${batch}/day-${r.no}.pdf`
        const { error: ue } = await supabase.storage.from('callsheet-mail').upload(path, blob, { contentType: 'application/pdf' })
        if (ue) throw ue
        uploaded.push(path); files.push({ sheet_id: r.sheet!.id, path })
      }
      setBusy('Sending')
      const { error: e } = await supabase.rpc('send_call_sheets', { sid: block.id, batch, files })
      if (e) throw e
      kickEmail()
      setOpen(false); refresh(); void log.refetch()
    } catch (e) {
      if (uploaded.length) void supabase.storage.from('callsheet-mail').remove(uploaded)
      setError(friendlyError(e))
    } finally { setBusy(null) }
  }

  const last = log.data?.[0]
  const left = preview.data?.left_today ?? 0
  const people = preview.data?.recipients ?? 0
  return (
    <section className="lb-card lb-stack" style={{ padding: 16 }} aria-label="Lock, publish and send call sheets">
      <div className="lb-spread">
        <div>
          <h2 className="lb-heading" style={{ margin: 0 }}>Call sheets of {block.name}</h2>
          <span className="lb-caption">
            {total === 0 ? 'No call sheets in this block yet.' : `${lockedCount} of ${total} locked, ${publishedCount} of ${total} published.`}
            {' '}{allLocked ? (allPublished ? 'Everything is published and can be sent.' : 'Everything is locked. Sending publishes them and emails them all at once.') : 'Lock every call sheet to send them. They are sent all at once.'}
            {noSheet > 0 ? ` ${noSheet} shoot ${noSheet === 1 ? 'day has' : 'days have'} no call sheet.` : ''}
          </span>
        </div>
        <span className="lb-row">
          {total > 0 && !allLocked && <button className="lb-btn" disabled={busy !== null} onClick={() => void setLock(true)}>Lock all call sheets</button>}
          {allLocked && <LockButton locked noun="all call sheets" disabled={busy !== null} onClick={() => (publishedCount > 0 ? setConfirmUnlock(true) : void setLock(false))} />}
          <button className="lb-btn" disabled={!allLocked || allPublished || busy !== null} onClick={() => void doPublishAll()}>{busy === 'publish' ? 'Publishing' : 'Publish all'}</button>
          <button className="lb-btn lb-btn--primary" disabled={!allLocked || busy !== null} title={allLocked ? undefined : 'Lock every call sheet first'} onClick={() => { setError(null); setOpen(true) }}>Send call sheets</button>
        </span>
      </div>
      {error && !open && <p className="lb-error" role="alert">{error}</p>}
      {last && <p className="lb-caption">Last sent {when(last.at)} by {last.sender}: {last.sent} of {last.people} delivered{last.waiting ? `, ${last.waiting} waiting` : ''}{last.failed ? `, ${last.failed} failed` : ''}.</p>}
      {confirmUnlock && (
        <Dialog title="Unlock all call sheets?" onClose={() => setConfirmUnlock(false)}>
          <p>{UNLOCK_NOTE}</p>
          <div className="lb-actions">
            <button className="lb-btn" onClick={() => setConfirmUnlock(false)}>Keep them locked</button>
            <button className="lb-btn lb-btn--danger" disabled={busy !== null} onClick={() => void setLock(false)}>Unlock all</button>
          </div>
        </Dialog>
      )}
      {open && (
        <Dialog title="Send call sheets" onClose={() => { if (busy === null) setOpen(false) }}>
          <div className="lb-stack">
            <p>
              {publishedCount < total ? 'This publishes the call sheets that are not published yet, then sends' : 'Send'} all {rows.length} call sheet{rows.length === 1 ? '' : 's'} of {block.name} to {preview.isLoading ? '…' : people} {people === 1 ? 'person' : 'people'}. Everyone on the project gets one email with all the sheets as PDF files.
            </p>
            {preview.data && people > left && <p className="lb-caption"><Icon name="warn" /> Today's limit leaves room for {left} emails. The rest go out tomorrow.</p>}
            {error && <p className="lb-error" role="alert">{error}</p>}
            <div className="lb-row" style={{ justifyContent: 'flex-end' }}>
              <button className="lb-btn" disabled={busy !== null} onClick={() => setOpen(false)}>Cancel</button>
              <button className="lb-btn lb-btn--primary" disabled={busy !== null || preview.isLoading || people === 0} onClick={() => void send()}>{busy ?? 'Send'}</button>
            </div>
          </div>
        </Dialog>
      )}
    </section>
  )
}

/** The lock of one call sheet. Unlocking a published sheet asks first, because it also un-publishes it. */
export function LockToggle({ sheetId, locked, published, refresh, onError, warning }: { sheetId: string; locked: boolean; published: boolean; refresh: () => void; onError?: (m: string) => void; warning?: string }) {
  const [busy, setBusy] = useState(false)
  const [ask, setAsk] = useState(false)
  const [warn, setWarn] = useState(false)
  async function flip() {
    setBusy(true); setAsk(false); setWarn(false)
    const { error } = await supabase.rpc('set_call_sheet_locked', { sheet: sheetId, lock_it: !locked })
    setBusy(false)
    if (error) onError?.(friendlyError(error)); else refresh()
  }
  return (
    <>
      <LockButton locked={locked} noun="call sheet" disabled={busy} onClick={() => (locked && published ? setAsk(true) : !locked && warning ? setWarn(true) : void flip())} />
      {warn && (
        <Dialog title="Not enough shooting time" onClose={() => setWarn(false)}>
          <p>{warning}</p>
          <p className="lb-caption">Change the shooting time or a shot's time first, or lock it as it is.</p>
          <div className="lb-actions">
            <button className="lb-btn lb-btn--primary" onClick={() => setWarn(false)}>Go back</button>
            <button className="lb-btn" disabled={busy} onClick={() => void flip()}>Lock anyway</button>
          </div>
        </Dialog>
      )}
      {ask && (
        <Dialog title="Unlock this call sheet?" onClose={() => setAsk(false)}>
          <p>{UNLOCK_NOTE}</p>
          <div className="lb-actions">
            <button className="lb-btn" onClick={() => setAsk(false)}>Keep it locked</button>
            <button className="lb-btn lb-btn--danger" disabled={busy} onClick={() => void flip()}>Unlock</button>
          </div>
        </Dialog>
      )}
    </>
  )
}
