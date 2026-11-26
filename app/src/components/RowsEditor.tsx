import { newId, type RowData } from '../lib/rowsSync'

export interface ColDef {
  key: string; label: string; w?: number
  kind?: 'text' | 'check' | 'scene' | 'pass' | 'shot'
  max?: number
}

/**
 * A table you type straight into: one row per take, clip, fixture or practical. Each column is a text box, a tick, a scene choice or Pass / Fail.
 * The table scrolls sideways when it is wider than the screen. Row order is the order shown; Copy repeats a row below it (handy for the next take).
 */
export function RowsEditor({ label, cols, rows, onChange, blank, disabled, sceneOptions = [], addLabel = 'Add row', copyKeys, onAdd, extra, noCopy, sheet, shotOptions }: {
  label: string; cols: ColDef[]; rows: RowData[]; onChange: (rows: RowData[]) => void; blank: () => Omit<RowData, 'id'>
  disabled?: boolean; sceneOptions?: { id: string; label: string }[]; addLabel?: string
  /** Columns a copied row carries over (the rest start empty); all of them when omitted. */
  copyKeys?: string[]
  /** Replaces what the add button does (the page adds the row itself) and `extra` is drawn next to it (for example a question). */
  onAdd?: () => void; extra?: React.ReactNode; noCopy?: boolean
  /** Draw it as a ruled paper form: every column visible on one line on a big screen, two lines on a phone or tablet. */
  sheet?: boolean
  /** The shots a row may point at (for a 'shot' column), usually the shots of the row's scene. */
  shotOptions?: (row: RowData) => { id: string; label: string }[]
}) {
  const set = (i: number, key: string, v: string | boolean) => onChange(rows.map((r, n) => (n === i ? { ...r, [key]: v } : r)))
  const add = () => (onAdd ? onAdd() : onChange([...rows, { id: newId(), ...blank() }]))
  const copy = (i: number) => {
    const src = rows[i], fresh = blank()
    const next: RowData = { id: newId(), ...fresh }
    for (const k of copyKeys ?? Object.keys(fresh)) if (k in src) next[k] = src[k]
    onChange([...rows.slice(0, i + 1), next, ...rows.slice(i + 1)])
  }
  return (
    <div className="lb-stack" style={{ gap: 8 }}>
      <div className={'lb-scroll-x lb-rows' + (sheet ? ' lb-gt' : '')}>
        <table aria-label={label} style={sheet ? ({ '--cols': `${cols.map((c) => `minmax(0, ${((c.w ?? 90) / 10).toFixed(1)}fr)`).join(' ')} ${disabled ? '0px' : noCopy ? '40px' : '76px'}` } as React.CSSProperties) : undefined}>
          <thead><tr>{cols.map((c) => <th key={c.key} scope="col" style={sheet ? undefined : { minWidth: c.w ?? 90 }}>{c.label}</th>)}{!disabled && <th scope="col"><span className="lb-sr">Row actions</span></th>}</tr></thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={cols.length + 1} className="lb-caption lb-gt-empty" style={{ padding: 12 }}>Nothing here yet.</td></tr>}
            {rows.map((r, i) => (
              <tr key={r.id}>
                {cols.map((c) => (
                  <td key={c.key}>
                    {c.kind === 'check'
                      ? <input type="checkbox" className="lb-cellcheck" aria-label={`${c.label}, row ${i + 1}`} checked={Boolean(r[c.key])} disabled={disabled} onChange={(e) => set(i, c.key, e.target.checked)} />
                      : c.kind === 'shot'
                        ? <select className="lb-cell" aria-label={`${c.label}, row ${i + 1}`} value={String(r[c.key] ?? '')} disabled={disabled} onChange={(e) => set(i, c.key, e.target.value)}>
                            <option value="">None</option>{(shotOptions?.(r) ?? []).map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
                          </select>
                      : c.kind === 'scene'
                        ? <select className="lb-cell" aria-label={`${c.label}, row ${i + 1}`} value={String(r[c.key] ?? '')} disabled={disabled} onChange={(e) => set(i, c.key, e.target.value)}>
                            <option value="">None</option>{sceneOptions.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
                          </select>
                        : c.kind === 'pass'
                          ? <select className="lb-cell" aria-label={`${c.label}, row ${i + 1}`} value={String(r[c.key] ?? '')} disabled={disabled} onChange={(e) => set(i, c.key, e.target.value)}>
                              <option value="">Not tested</option><option value="pass">Pass</option><option value="fail">Fail</option>
                            </select>
                          : <input className="lb-cell" aria-label={`${c.label}, row ${i + 1}`} value={String(r[c.key] ?? '')} maxLength={c.max ?? 120} disabled={disabled} onChange={(e) => set(i, c.key, e.target.value)} />}
                  </td>
                ))}
                {!disabled && (
                  <td className="lb-rowtools">
                    {!noCopy && <button type="button" className="lb-iconbtn" aria-label={`Copy row ${i + 1}`} title="Copy this row below" onClick={() => copy(i)}>+</button>}
                    <button type="button" className="lb-iconbtn" aria-label={`Delete row ${i + 1}`} title="Delete this row" onClick={() => onChange(rows.filter((_, n) => n !== i))}>×</button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!disabled && <div className="lb-row"><button type="button" className="lb-btn lb-btn--sm" onClick={add}>{addLabel}</button>{extra}</div>}
    </div>
  )
}
