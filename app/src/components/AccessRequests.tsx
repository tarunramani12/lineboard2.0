import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Badge, useAction } from './ui'
import { friendlyError } from '../lib/errors'
import { accessWords, useDepartmentRequests, useDepartments, useDraftViewers, type DepartmentAccess } from '../lib/departments'
import { hodTeamIds, isOwnerOrAdmin, type Bundle } from '../lib/project'
import { supabase } from '../lib/supabase'

const errText = (e: unknown) => (e instanceof Error && !('code' in e) ? e.message : friendlyError(e))
const fmt = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })

/** For people who are not owner or admin: every department, what the person holds in it, and a request for more. */
export function DepartmentsCard({ b, pid }: { b: Bundle; pid: string }) {
  const qc = useQueryClient()
  const act = useAction()
  const deps = useDepartments(pid)
  const [asks, setAsks] = useState<Record<string, DepartmentAccess>>({})
  const refresh = () => { void qc.invalidateQueries({ queryKey: ['departments', pid] }); void qc.invalidateQueries({ queryKey: ['department-requests', pid] }) }
  async function ask(id: string, level: DepartmentAccess) {
    await act.run(async () => { const { error } = await supabase.rpc('request_department_access', { tid: id, ask: level }); if (error) throw error; refresh() }, errText)
  }
  async function withdraw(id: string) {
    await act.run(async () => { const { error } = await supabase.rpc('withdraw_department_request', { rid: id }); if (error) throw error; refresh() }, errText)
  }
  if (isOwnerOrAdmin(b)) return null
  const list = [...(deps.data ?? [])].sort((x, y) => x.name.localeCompare(y.name))
  const waiting = list.filter((d) => d.request).length
  return (
    <section className="lb-card lb-stack" aria-label="Departments">
      <div className="lb-spread">
        <h2 className="lb-heading" style={{ margin: 0 }}>Departments</h2>
        {waiting > 0 && <Badge kind="stale">{waiting} waiting</Badge>}
      </div>
      <p className="lb-caption">Every department on this project, who heads it, and what you hold in it. Ask for a department you are not in, or for more in one you read. The head of that department decides.</p>
      {act.error && <p className="lb-error" role="alert">{act.error}</p>}
      <ul className="lb-unlist">
        {list.map((d) => {
          const has = d.mine?.access ?? null
          const want: DepartmentAccess = has === 'read' ? 'write' : (asks[d.id] ?? 'read')
          const heads = d.heads.length ? d.heads.join(', ') : null
          return (
            <li key={d.id} style={{ justifyContent: 'space-between', minHeight: 44, gap: 12, flexWrap: 'wrap' }}>
              <span className="lb-stack" style={{ gap: 0 }}>
                <strong>{d.name}</strong>
                <span className="lb-caption">
                  {d.is_acting ? 'Cast. Cast only read the call sheets.' : heads ? `${d.hod_role ? d.hod_role + ': ' : 'Head: '}${heads}` : 'No head yet'}
                  {' · '}{d.mine?.is_hod ? 'You are the head' : accessWords(has)}
                </span>
              </span>
              {d.mine?.is_hod || has === 'write' || d.is_acting ? null : d.request
                ? <span className="lb-row"><Badge kind="stale">Asked for {accessWords(d.request.asked)}</Badge><button className="lb-btn lb-btn--sm" disabled={act.busy} onClick={() => void withdraw(d.request!.id)}>Withdraw</button></span>
                : !heads
                  ? <span className="lb-caption">Cannot be asked until a head is added</span>
                  : (
                    <span className="lb-row">
                      <select className="lb-input" style={{ width: 'auto' }} aria-label={`What to ask for in ${d.name}`} value={want} disabled={has === 'read'} onChange={(e) => setAsks((cur) => ({ ...cur, [d.id]: e.target.value as DepartmentAccess }))}>
                        {has === null && <option value="read">Read</option>}
                        <option value="write">Read, Write</option>
                      </select>
                      <button className="lb-btn lb-btn--sm" disabled={act.busy} onClick={() => void ask(d.id, want)}>Request</button>
                    </span>
                  )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}

/** For the owner, admins and heads of department: requests for a department that wait for them. */
export function DepartmentRequestsPanel({ b, pid }: { b: Bundle; pid: string }) {
  const qc = useQueryClient()
  const admin = isOwnerOrAdmin(b)
  const reqs = useDepartmentRequests(pid, true)
  const act = useAction()
  const waiting = (reqs.data ?? []).filter((r) => r.member_id !== b.me.id)
  const refresh = () => { for (const k of ['department-requests', 'departments', 'project', 'castcrew']) void qc.invalidateQueries({ queryKey: [k, pid] }) }
  async function decide(id: string, approve: boolean, give: DepartmentAccess = 'read') {
    await act.run(async () => { const { error } = await supabase.rpc('decide_department_request', { rid: id, approve, give }); if (error) throw error; refresh() }, errText)
  }
  if (!admin && hodTeamIds(b).length === 0) return null
  return (
    <section className="lb-card lb-stack" style={{ padding: 16 }} aria-label="Requests for a department">
      <div className="lb-spread">
        <h2 className="lb-heading" style={{ margin: 0 }}>Requests for a department</h2>
        {waiting.length > 0 && <Badge kind="stale">{waiting.length} waiting</Badge>}
      </div>
      {act.error && <p className="lb-error" role="alert">{act.error}</p>}
      {waiting.length === 0 ? <p className="lb-caption">No one is waiting. When a member asks for a department they appear here.</p> : (
        <ul className="lb-unlist">
          {waiting.map((r) => (
            <li key={r.id} style={{ justifyContent: 'space-between' }}>
              <span className="lb-stack" style={{ gap: 2 }}>
                <strong>{r.name}</strong>
                <span className="lb-caption">Asks for {accessWords(r.asked)} in {r.team_name} on {fmt(r.created_at)}. {r.has ? `Now: ${accessWords(r.has)}.` : 'Not in this department yet.'}</span>
              </span>
              <span className="lb-row">
                <button className={'lb-btn lb-btn--sm' + (r.asked === 'read' ? ' lb-btn--primary' : '')} disabled={act.busy} onClick={() => void decide(r.id, true, 'read')}>Give Read</button>
                <button className={'lb-btn lb-btn--sm' + (r.asked === 'write' ? ' lb-btn--primary' : '')} disabled={act.busy} onClick={() => void decide(r.id, true, 'write')}>Give Read, Write</button>
                <button className="lb-btn lb-btn--sm" disabled={act.busy} onClick={() => void decide(r.id, false)}>Decline</button>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

/** Admins: who besides the schedule editors may see draft (unlocked) schedules. */
export function ScheduleDrafts({ b, pid }: { b: Bundle; pid: string }) {
  const qc = useQueryClient()
  const q = useDraftViewers(pid)
  const act = useAction()
  const on = new Set((q.data ?? []).map((v) => v.member_id))
  const people = b.people.filter((p) => !p.former && p.role === 'member')
  async function toggle(mid: string, allow: boolean) {
    await act.run(async () => {
      const r = allow ? await supabase.from('schedule_draft_viewers').insert({ member_id: mid, project_id: pid }) : await supabase.from('schedule_draft_viewers').delete().eq('member_id', mid)
      if (r.error) throw r.error
      await qc.invalidateQueries({ queryKey: ['draft-viewers', pid] })
    }, errText)
  }
  const editsSchedule = (mid: string) => b.memberTeams.some((l) => l.member_id === mid && (l.is_hod || l.can_edit) && b.access.some((a) => a.team_id === l.team_id && a.section === 'schedule' && a.level === 'edit'))
  return (
    <section className="lb-box">
      <div className="lb-section-pad lb-stack">
        <h2 className="lb-heading">Who sees draft blocks</h2>
        <p className="lb-caption">Cast and crew see only locked blocks. People who edit the Schedule, the admins always see drafts. Tick anyone else who should see the whole block.</p>
        {act.error && <p className="lb-error" role="alert">{act.error}</p>}
      </div>
      {people.length === 0 && <div className="lb-section-pad"><p className="lb-caption">No members yet.</p></div>}
      {people.map((p) => (
        <label key={p.id} className="lb-tr" style={{ gridTemplateColumns: 'minmax(0,1fr) auto', minHeight: 44, cursor: 'pointer' }}>
          <span className="lb-body-strong">{p.name}</span>
          {editsSchedule(p.id)
            ? <span className="lb-caption">Edits the schedule</span>
            : <input type="checkbox" style={{ width: 22, height: 22 }} checked={on.has(p.id)} disabled={act.busy} aria-label={`${p.name} sees draft blocks`} onChange={(e) => void toggle(p.id, e.target.checked)} />}
        </label>
      ))}
    </section>
  )
}
