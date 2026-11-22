/**
 * The scenes a thing is used in: an All scenes tick (so nobody has to tick every scene), and below it one tick per scene.
 * With All scenes on, the single ticks are off: every scene counts, including scenes added later.
 */
export function ScenePicker({ options, picked, allScenes, onChange, disabled, allHint, emptyText }: {
  options: { id: string; label: string }[]; picked: Set<string>; allScenes: boolean
  onChange: (picked: Set<string>, allScenes: boolean) => void; disabled?: boolean; allHint?: string; emptyText?: string
}) {
  return (
    <div className="lb-field">
      <span className="lb-label">Scenes</span>
      <label className="lb-check">
        <input type="checkbox" checked={allScenes} disabled={disabled} onChange={(e) => onChange(picked, e.target.checked)} />
        <span><strong>All scenes</strong>{allHint ? <span className="lb-caption"> {allHint}</span> : null}</span>
      </label>
      {options.length === 0 ? <span className="lb-caption">{emptyText ?? 'There are no scenes to pick yet.'}</span> : (
        <div className="lb-checks" role="group" aria-label="Scenes">
          {options.map((s) => (
            <label key={s.id} className="lb-check">
              <input type="checkbox" checked={allScenes || picked.has(s.id)} disabled={disabled || allScenes}
                onChange={(e) => { const n = new Set(picked); if (e.target.checked) n.add(s.id); else n.delete(s.id); onChange(n, allScenes) }} />
              <span>{s.label}</span>
            </label>
          ))}
        </div>
      )}
    </div>
  )
}
