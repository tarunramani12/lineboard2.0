import { useDrawInput } from '../lib/penMode'

/** The Pen only / Finger and pen switch in a drawing toolbar. Hidden on a computer with no touch screen. */
export function DrawInputToggle() {
  const { mode, set, touch } = useDrawInput()
  if (!touch) return null
  return (
    <div className="lb-seg" role="group" aria-label="Who can draw on a touch screen" title="Pen only ignores a resting palm or knuckle">
      <button type="button" aria-pressed={mode === 'pen'} onClick={() => set('pen')}>Pen only</button>
      <button type="button" aria-pressed={mode === 'finger'} onClick={() => set('finger')}>Finger and pen</button>
    </div>
  )
}
