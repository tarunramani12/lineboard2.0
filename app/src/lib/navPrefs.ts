import { useCallback, useSyncExternalStore } from 'react'

/**
 * Which pages the person sees in the navigation bar (the section list on a tablet or laptop, the bottom bar on a phone).
 * Remembered on this device, for this project and this account. By default every page is shown. Export and settings is always shown.
 */
export const ALWAYS_SHOWN = 'export'

const keyOf = (pid: string, uid: string) => `lb-nav-hidden:${pid}:${uid}`

/** The saved list of hidden pages (their paths), cleaned: only strings, never the page that is always shown. */
export function parseHidden(raw: string | null): string[] {
  if (!raw) return []
  try {
    const v = JSON.parse(raw) as unknown
    if (!Array.isArray(v)) return []
    return [...new Set(v.filter((x): x is string => typeof x === 'string' && x !== ALWAYS_SHOWN))]
  } catch { return [] }
}

export function setShown(hidden: string[], path: string, shown: boolean): string[] {
  if (path === ALWAYS_SHOWN) return hidden.filter((p) => p !== ALWAYS_SHOWN)
  const rest = hidden.filter((p) => p !== path)
  return shown ? rest : [...rest, path]
}

const listeners = new Set<() => void>()
const read = (k: string): string => { try { return localStorage.getItem(k) ?? '' } catch { return '' } }
function subscribe(cb: () => void) {
  listeners.add(cb)
  window.addEventListener('storage', cb)
  return () => { listeners.delete(cb); window.removeEventListener('storage', cb) }
}

/** The hidden pages for this person and project, and ways to change them. Changes show at once in every open place. */
export function useNavHidden(pid: string, uid: string) {
  const key = keyOf(pid, uid)
  const raw = useSyncExternalStore(subscribe, () => read(key), () => '')
  const hidden = parseHidden(raw || null)
  const write = useCallback((next: string[]) => {
    try { if (next.length) localStorage.setItem(key, JSON.stringify(next)); else localStorage.removeItem(key) } catch { /* private window: not remembered */ }
    listeners.forEach((l) => l())
  }, [key])
  const set = useCallback((path: string, shown: boolean) => write(setShown(parseHidden(read(key) || null), path, shown)), [key, write])
  const showAll = useCallback(() => write([]), [write])
  return { hidden: new Set(hidden), set, showAll }
}
