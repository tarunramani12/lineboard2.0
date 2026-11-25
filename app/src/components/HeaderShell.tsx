import { useLayoutEffect, useRef, type ReactNode } from 'react'

/** Tablet and desktop float the bars as panels with a 12px gap; a phone has none. Keep in step with the 640px rules in index.css. */
const WIDE = '(min-width: 640px)'
const GAP = 12

/**
 * Publishes the heights the rest of the page needs. --topbar-h: where the logo bar ends (its gap above it included).
 * --header-h: where the info and quick bars end (wide: the gap under the logo bar included), so anything sticky or scrolled to leaves room for both.
 */
function publish() {
  const root = document.documentElement
  const wide = window.matchMedia(WIDE).matches
  const top = (document.getElementById('lb-topbar-shell')?.getBoundingClientRect().height ?? 0) + (wide ? GAP : 0)
  const slot = document.getElementById('lb-header-slot')?.getBoundingClientRect().height ?? 0
  root.style.setProperty('--topbar-h', `${Math.round(top)}px`)
  root.style.setProperty('--header-h', `${Math.round(top + slot + (wide ? GAP : 0))}px`)
}

function useMeasure(id: string) {
  useLayoutEffect(() => {
    const el = document.getElementById(id)
    if (!el) return
    publish()
    const ro = new ResizeObserver(publish)
    ro.observe(el)
    const mq = window.matchMedia(WIDE)
    mq.addEventListener('change', publish)
    return () => { ro.disconnect(); mq.removeEventListener('change', publish); document.documentElement.style.removeProperty('--header-h'); document.documentElement.style.removeProperty('--topbar-h') }
  }, [id])
}

/**
 * The logo bar across the top (a floating panel on tablet and desktop). It stays fixed while the page scrolls. The section list starts right
 * under it, and the page's info bar and quick bar (HeaderSlot) sit in the right column beside the section list, not above it.
 */
export function HeaderShell({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useMeasure('lb-topbar-shell')
  return <div className="lb-header" id="lb-topbar-shell" ref={ref}>{children}</div>
}

/**
 * Where the page's PageHeader draws its info bar and quick bar. On tablet and desktop it is the top of the right column (under the logo bar,
 * beside the section list); on a phone it is a full-width block under the logo bar. Sticky like the logo bar. Its height is published
 * (with the logo bar's) as --header-h so the scene list and "go to a scene" leave room for it.
 */
export function HeaderSlot({ flat }: { flat?: boolean } = {}) {
  useMeasure('lb-header-slot')
  return (
    <div className={'lb-slot-hold' + (flat ? ' lb-slot-hold--flat' : '')}>
      <div id="lb-header-slot" className="lb-header lb-header--slot" />
    </div>
  )
}
