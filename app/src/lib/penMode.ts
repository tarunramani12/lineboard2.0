import { useSyncExternalStore } from 'react'

/**
 * Who may draw. On a tablet the Apple Pencil draws and a resting palm or knuckle must not. So there are two modes:
 * 'pen' = only a pen (and the mouse) draws, touches are ignored; 'finger' = fingers draw too (a phone, or a tablet without a pencil).
 * The default follows the device: pen on a tablet, finger on a phone. The first time a pen touches the screen the app switches to pen on its own,
 * unless the person has chosen a mode with the switch. The choice is remembered on the device and shared by every drawing area.
 */
export type DrawInput = 'pen' | 'finger'
const KEY = 'lineboard.draw-input'
const listeners = new Set<() => void>()
let seenPen = false
const stored = (): DrawInput | null => { try { const v = localStorage.getItem(KEY); return v === 'pen' || v === 'finger' ? v : null } catch { return null } }
let explicit: DrawInput | null = stored()

const touchDevice = () => typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0
/** A tablet, not a phone: touch screen and a short side of at least 600 CSS pixels. */
const isTablet = () => touchDevice() && Math.min(screen.width, screen.height) >= 600
const current = (): DrawInput => explicit ?? (seenPen || isTablet() ? 'pen' : 'finger')

const subscribe = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn) } }
const emit = () => listeners.forEach((l) => l())

export function setDrawInput(v: DrawInput) {
  explicit = v
  try { localStorage.setItem(KEY, v) } catch { /* private window */ }
  emit()
}

/** Call with every pointer event on a drawing area. Returns whether it may draw or move things. */
export function drawAllowed(e: { pointerType: string }): boolean {
  if (e.pointerType === 'pen' && !seenPen) { seenPen = true; emit() }
  return !(current() === 'pen' && e.pointerType === 'touch')
}

export function useDrawInput() {
  const mode = useSyncExternalStore(subscribe, current, () => 'finger' as DrawInput)
  return { mode, set: setDrawInput, touch: touchDevice() }
}
