import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Dialog, useAction } from './ui'
import { friendlyError } from '../lib/errors'
import { supabase } from '../lib/supabase'

export interface ScriptRow {
  id: string; project_id: string; title: string; written_by: string; owner_name: string; version: string
  registry: '' | 'WGA' | 'Copyright Office' | 'Other'; registration_no: string; copyright_holder: string; contact: string; notes: string
}
const REGISTRIES: ScriptRow['registry'][] = ['', 'WGA', 'Copyright Office', 'Other']

export function useScriptRow(pid: string | undefined) {
  return useQuery({
    queryKey: ['script-row', pid],
    enabled: Boolean(pid),
    staleTime: 0,
    queryFn: async () => {
      const { data, error } = await supabase.from('scripts').select('*').eq('project_id', pid!).maybeSingle()
      if (error) return null   // the table does not exist yet
      return data as ScriptRow | null
    },
  })
}

/** The details of the script: title, writer, version, who owns it and where it is registered. Direction edits; everyone on the project reads. */
export function ScriptDetails({ pid, canEdit, onClose }: { pid: string; canEdit: boolean; onClose: () => void }) {
  const qc = useQueryClient()
  const q = useScriptRow(pid)
  const act = useAction()
  const row = q.data
  const [f, setF] = useState<Partial<ScriptRow> | null>(null)
  const v = <K extends keyof ScriptRow>(k: K): ScriptRow[K] | string => (f?.[k] ?? row?.[k] ?? '') as ScriptRow[K]
  const set = (k: keyof ScriptRow, val: string) => setF((cur) => ({ ...(cur ?? {}), [k]: val }))
  async function save() {
    if (!f) { onClose(); return }
    const ok = await act.run(async () => {
      const { data, error } = await supabase.from('scripts').update(f).eq('project_id', pid).select('id')
      if (error) throw error
      if (!data?.length) throw new Error('You do not have permission to change the script details.')
      await qc.invalidateQueries({ queryKey: ['script-row', pid] })
      return true
    }, (e) => (e instanceof Error && !('code' in e) ? e.message : friendlyError(e)))
    if (ok) onClose()
  }
  const input = (id: string, label: string, k: keyof ScriptRow, max: number, hint?: string) => (
    <div className="lb-field"><label htmlFor={id}>{label}</label>
      <input id={id} className="lb-input" value={String(v(k))} maxLength={max} disabled={!canEdit} onChange={(e) => set(k, e.target.value)} />
      {hint && <span className="lb-caption">{hint}</span>}</div>
  )
  return (
    <Dialog title="Script details" onClose={onClose}>
      {q.isLoading ? <p className="lb-caption" role="status">Loading</p> : !row ? <p className="lb-caption">The script details are not available yet.</p> : (
        <>
          {!canEdit && <p className="lb-caption">Direction keeps these details. You can read them.</p>}
          {input('sd-title', 'Title', 'title', 200)}
          {input('sd-by', 'Written by', 'written_by', 300)}
          <div className="lb-shotgrid">
            {input('sd-ver', 'Version', 'version', 60, 'For example First draft, or 2.1.')}
            {input('sd-owner', 'Owner', 'owner_name', 200, 'The person or company that owns the script.')}
          </div>
          <div className="lb-shotgrid">
            <div className="lb-field"><label htmlFor="sd-reg">Registered with</label>
              <select id="sd-reg" className="lb-input" value={String(v('registry'))} disabled={!canEdit} onChange={(e) => set('registry', e.target.value)}>
                {REGISTRIES.map((r) => <option key={r} value={r}>{r || 'Not registered'}</option>)}
              </select></div>
            {input('sd-regno', 'Registration number', 'registration_no', 100)}
          </div>
          {input('sd-ch', 'Copyright holder', 'copyright_holder', 200)}
          {input('sd-contact', 'Contact', 'contact', 300, 'An address, email or phone for the script.')}
          <div className="lb-field"><label htmlFor="sd-notes">Notes</label>
            <textarea id="sd-notes" className="lb-input lb-textarea" rows={3} maxLength={2000} value={String(v('notes'))} disabled={!canEdit} onChange={(e) => set('notes', e.target.value)} /></div>
          {act.error && <p className="lb-error" role="alert">{act.error}</p>}
          <div className="lb-actions"><button className="lb-btn" onClick={onClose}>{canEdit ? 'Cancel' : 'Close'}</button>
            {canEdit && <button className="lb-btn lb-btn--primary" disabled={act.busy || !f} onClick={() => void save()}>{act.busy ? 'Saving' : 'Save'}</button>}</div>
        </>
      )}
    </Dialog>
  )
}
