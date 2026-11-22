// Lock and send the call sheets of one block. One email per person, with every published sheet of the block attached as a PDF.
import { useState } from 'react'
import { Banner, Dialog, Icon } from './ui'
import { callSheetPdf } from '../lib/callsheetPdf'
import { diffSnapshots, useSendLog, useSendPreview, type CallSheet, type SheetRevision } from '../lib/callsheets'
import { kickEmail } from '../lib/email'
import { friendlyError } from '../lib/errors'
import type { ShootDay } from '../lib/schedule'
import { supabase } from '../lib/supabase'

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

export function CallSheetSend({ pid, block, days, sheets, revisions, nameOf, refresh }: {
  pid: string; block: { id: string; name: string }; days: ShootDay[]
  sheets: Map<string, CallSheet>; revisions: Map<string, SheetRevision[]>; nameOf: (uid: string | null) => string; refresh: () => void
}) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const log = useSendLog(block.id, true)
  const preview = useSendPreview(block.id, open)

  const rows = days.map((d, i) => ({ day: d, no: i + 1, sheet: sheets.get(d.id) })).filter((r) => r.sheet)
  const total = rows.length
  const lockedCount = rows.filter((r) => r.sheet!.locked).length
  const sendable = rows.filter((r) => r.sheet!.rev_no > 0)
  const notPublished = rows.filter((r) => r.sheet!.rev_no === 0)
  const notLocked = sendable.filter((r) => !r.sheet!.locked)
  const allLocked = total > 0 && lockedCount === total

  async function setLock(lock: boolean) {
    setBusy('lock'); setError(null)
    const { error: e } = await supabase.rpc('set_block_sheets_locked', { sid: block.id, lock_it: lock })
    setBusy(null)
    if (e) setError(friendlyError(e)); else refresh()
  }

  async function send() {
    setBusy('send'); setError(null)
    const batch = crypto.randomUUID()
    const uploaded: string[] = []
    try {
      const files: { sheet_id: string; path: string }[] = []
      for (const [i, r] of sendable.entries()) {
        setBusy(`PDF ${i + 1} of ${sendable.length}`)
        const revs = revisions.get(r.sheet!.id) ?? []
        const latest = revs[revs.length - 1]
        if (!latest) continue
        const blob = await callSheetPdf(latest.snapshot, {
          size: 'a4', rev: latest.rev_no, sentBy: nameOf(latest.published_by), sentAt: latest.published_at,
          diff: diffSnapshots(revs[revs.length - 2]?.snapshot, latest.snapshot), locked: r.sheet!.locked,
        })
        const path = `${pid}/${batch}/day-${r.no}-rev-${latest.rev_no}.pdf`
        const { error: ue } = await supabase.storage.from('callsheet-mail').upload(path, blob, { contentType: 'application/pdf' })
        if (ue) throw ue
        uploaded.push(path); files.push({ sheet_id: r.sheet!.id, path })
      }
      setBusy('Sending')
      const { error: e } = await supabase.rpc('send_call_sheets', { sid: block.id, batch, files, anyway: notLocked.length > 0 })
      if (e) throw e
      kickEmail()
      setOpen(false); void log.refetch()
    } catch (e) {
      if (uploaded.length) void supabase.storage.from('callsheet-mail').remove(uploaded)
      setError(friendlyError(e))
    } finally { setBusy(null) }
  }

  const last = log.data?.[0]
  const left = preview.data?.left_today ?? 0
  const people = preview.data?.recipients ?? 0
  return (
    <section className="lb-card lb-stack" style={{ padding: 16 }} aria-label="Lock and send call sheets">
      <div className="lb-spread">
        <div>
          <h2 className="lb-heading" style={{ margin: 0 }}>Send the call sheets of {block.name}</h2>
          <span className="lb-caption">{total === 0 ? 'No call sheets in this block yet.' : `${lockedCount} of ${total} locked, ${sendable.length} published.`} One email per person, with every published sheet attached.</span>
        </div>
        <span className="lb-row">
          <button className="lb-btn" disabled={total === 0 || busy !== null} onClick={() => void setLock(!allLocked)}>
            <Icon name={allLocked ? 'unlock' : 'lock'} /> {allLocked ? 'Unlock call sheets' : 'Lock call sheets'}
          </button>
          <button className="lb-btn lb-btn--primary" disabled={sendable.length === 0 || busy !== null} onClick={() => { setError(null); setOpen(true) }}>Send call sheets</button>
        </span>
      </div>
      {error && !open && <p className="lb-error" role="alert">{error}</p>}
      {last && <p className="lb-caption">Last sent {when(last.at)} by {last.sender}: {last.sent} of {last.people} delivered{last.waiting ? `, ${last.waiting} waiting` : ''}{last.failed ? `, ${last.failed} failed` : ''}{last.unlocked ? `, ${last.unlocked} sheet${last.unlocked === 1 ? '' : 's'} not locked at the time` : ''}.</p>}
      {open && (
        <Dialog title="Send call sheets" onClose={() => { if (busy === null) setOpen(false) }}>
          <div className="lb-stack">
            <p>
              Send {sendable.length} call sheet{sendable.length === 1 ? '' : 's'} of {block.name} to {preview.isLoading ? '…' : people} {people === 1 ? 'person' : 'people'}. Everyone on the project gets one email with all the sheets as PDF files.
            </p>
            {notLocked.length > 0 && (
              <Banner kind="alert" lead="Not locked.">
                Shoot day {notLocked.map((r) => r.no).join(', ')} {notLocked.length === 1 ? 'is' : 'are'} not locked, so {notLocked.length === 1 ? 'it' : 'they'} may still change. You can cancel and lock the call sheets first, or send anyway. Those PDFs show an open padlock.
              </Banner>
            )}
            {notPublished.length > 0 && <p className="lb-caption">Left out, not published yet: shoot day {notPublished.map((r) => r.no).join(', ')}.</p>}
            {preview.data && people > left && <p className="lb-caption"><Icon name="warn" /> Today's limit leaves room for {left} emails. The rest go out tomorrow.</p>}
            {error && <p className="lb-error" role="alert">{error}</p>}
            <div className="lb-row" style={{ justifyContent: 'flex-end' }}>
              <button className="lb-btn" disabled={busy !== null} onClick={() => setOpen(false)}>Cancel</button>
              <button className={'lb-btn ' + (notLocked.length > 0 ? 'lb-btn--danger' : 'lb-btn--primary')} disabled={busy !== null || preview.isLoading || people === 0} onClick={() => void send()}>
                {busy ? busy : notLocked.length > 0 ? 'Send anyway' : 'Send'}
              </button>
            </div>
          </div>
        </Dialog>
      )}
    </section>
  )
}

/** The lock of one call sheet: green and closed when locked, red and open when not. Tap to switch. */
export function LockToggle({ sheetId, locked, refresh, onError }: { sheetId: string; locked: boolean; refresh: () => void; onError?: (m: string) => void }) {
  const [busy, setBusy] = useState(false)
  async function flip() {
    setBusy(true)
    const { error } = await supabase.rpc('set_call_sheet_locked', { sheet: sheetId, lock_it: !locked })
    setBusy(false)
    if (error) onError?.(friendlyError(error)); else refresh()
  }
  return (
    <button type="button" className={'lb-lockbtn ' + (locked ? 'lb-lockbtn--on' : 'lb-lockbtn--off')} disabled={busy} aria-pressed={locked}
      title={locked ? 'Locked. Tap to unlock.' : 'Unlocked. Tap to lock.'} onClick={() => void flip()}>
      <Icon name={locked ? 'lock' : 'unlock'} /> {locked ? 'Locked' : 'Unlocked'}
    </button>
  )
}
