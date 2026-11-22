// Sends queued email through Resend. The queue, the caps and the retries live in the database (migration 0024).
// This function can only send what is already in the outbox, so a signed-in caller cannot make it send anything else.
// Secrets: RESEND_API_KEY (set by the owner in Supabase). SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { encodeBase64 } from 'jsr:@std/encoding@1/base64'

const DOMAIN = 'lineboard.app'
const APP = 'https://lineboard.app'

type Row = { id: string; project_id: string | null; kind: string; to_email: string; payload: Record<string, any> }

function compose(r: Row): { subject: string; text: string } {
  const p = r.payload ?? {}
  switch (r.kind) {
    case 'join_request':
      return {
        subject: `${p.person} asked to join ${p.project}`,
        text: `${p.person} asked to join ${p.project} in the ${p.team} team${p.role ? ` as ${p.role}` : ''}.\n\nOpen LineBoard to approve or decline the request:\n${APP}\n`,
      }
    case 'join_decision':
      return p.approved
        ? { subject: `You are in: ${p.project}`, text: `Your request to join ${p.project} (${p.team}) was approved.\n\nOpen the project:\n${APP}\n` }
        : { subject: `Your request to join ${p.project}`, text: `Your request to join ${p.project} (${p.team}) was not approved. You can ask the team directly.\n\n${APP}\n` }
    case 'invite':
      return {
        subject: `${p.person} invited you to ${p.project} on LineBoard`,
        text: `${p.person} invited you to the film project ${p.project}, in the ${p.team} department${p.hod ? ' as head of department' : ''}.\n\nTo accept: open LineBoard, then create an account or sign in with THIS email address (${r.to_email}). You join the project automatically.\n${APP}\n\nThe invitation is valid until ${p.expires ? new Date(p.expires).toISOString().slice(0, 10) : 'it expires'}.\n`,
      }
    case 'call_sheet': {
      const files = (p.files ?? []) as { day: number; date: string; rev: number; locked: boolean }[]
      const lines = files.map((f) => `- Shoot day ${f.day}, ${f.date}, revision ${f.rev}, ${f.locked ? 'locked' : 'NOT locked'}`).join('\n')
      return {
        subject: `Call sheets: ${p.block} (${p.project})`,
        text: `${p.sender} sent you the call sheets of ${p.block} for ${p.project}. They are attached as PDF files.\n\n${lines}\n${p.unlocked > 0 ? `\nNote: ${p.unlocked} of these call sheets were not locked when they were sent, so they may still change.\n` : ''}\nThe newest versions are always in LineBoard:\n${APP}\n`,
      }
    }
    case 'test':
      return { subject: 'Test email from LineBoard', text: 'This is a test email. If you can read it, sending works.\n' }
    default:
      return { subject: p.subject ?? 'Message from LineBoard', text: p.text ?? '' }
  }
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('Use POST', { status: 405 })
  const key = Deno.env.get('RESEND_API_KEY')
  if (!key) return Response.json({ error: 'RESEND_API_KEY is not set' }, { status: 500 })
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })

  const { data: rows, error } = await db.rpc('claim_outbox', { batch: 10 })
  if (error) return Response.json({ error: error.message }, { status: 500 })
  let sent = 0, failed = 0
  const pdfCache = new Map<string, string>()   // path -> base64, so a batch downloads each PDF once per run
  const batches = new Map<string, string[]>()   // call sheet batch id -> PDF paths, removed once nothing in the batch is waiting
  for (const r of (rows ?? []) as Row[]) {
    let fromName = 'LineBoard', fromId = 'noreply', replyTo: string | undefined
    if (r.project_id) {
      const { data: p } = await db.from('projects').select('name, mail_id, mail_name, reply_to, owner_id').eq('id', r.project_id).single()
      if (p) {
        fromName = `${(p.mail_name || p.name).replace(/[<>"\r\n]/g, '')} (via LineBoard)`
        if (p.mail_id) fromId = p.mail_id
        if (p.reply_to) replyTo = p.reply_to
        else {
          const { data: u } = await db.auth.admin.getUserById(p.owner_id)
          replyTo = u?.user?.email ?? undefined
        }
      }
    }
    const { subject, text } = compose(r)
    let attachments: { filename: string; content: string }[] | undefined
    if (r.kind === 'call_sheet') {
      const fl = (r.payload.files ?? []) as { path: string; day: number; rev: number }[]
      batches.set(String(r.payload.batch), fl.map((f) => f.path))
      try {
        attachments = []
        for (const f of fl) {
          let content = pdfCache.get(f.path)
          if (!content) {
            const { data: blob, error: de } = await db.storage.from('callsheet-mail').download(f.path)
            if (de || !blob) throw new Error(`PDF missing: ${f.path}`)
            content = encodeBase64(new Uint8Array(await blob.arrayBuffer())); pdfCache.set(f.path, content)
          }
          attachments.push({ filename: `call-sheet-day-${f.day}-rev-${f.rev}.pdf`, content })
        }
      } catch (e) {
        await db.rpc('finish_outbox', { oid: r.id, success: false, provider: null, err: String(e).slice(0, 200) }); failed++
        continue
      }
    }
    const footer = `\n--\nSent by LineBoard for a film project. If this email is not for you, ignore it or report it to abuse@${DOMAIN}.\n`
    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', 'Idempotency-Key': r.id },
        body: JSON.stringify({ from: `${fromName} <${fromId}@${DOMAIN}>`, to: [r.to_email], reply_to: replyTo, subject, text: text + footer, attachments }),
      })
      const body = await res.json().catch(() => ({}))
      if (res.ok) { await db.rpc('finish_outbox', { oid: r.id, success: true, provider: body.id ?? null, err: '' }); sent++ }
      else { await db.rpc('finish_outbox', { oid: r.id, success: false, provider: null, err: `${res.status} ${body.message ?? ''}` }); failed++ }
    } catch (e) {
      await db.rpc('finish_outbox', { oid: r.id, success: false, provider: null, err: String(e).slice(0, 200) }); failed++
    }
  }
  for (const [batch, paths] of batches) {
    const { count } = await db.from('email_outbox').select('id', { count: 'exact', head: true }).eq('kind', 'call_sheet').filter('payload->>batch', 'eq', batch).in('status', ['queued', 'sending'])
    if (!count) await db.storage.from('callsheet-mail').remove(paths)
  }
  return Response.json({ sent, failed })
})
