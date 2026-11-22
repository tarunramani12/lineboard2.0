import { useLayoutEffect, useRef, type ReactNode } from 'react'

/** Publishes the heights the rest of the page needs: --topbar-h (the logo bar) and --header-h (logo bar plus the info and quick bars). */
function publish() {
  const root = document.documentElement
  const top = document.getElementById('lb-topbar-shell')?.getBoundingClientRect().height ?? 0
  const slot = document.getElementById('lb-header-slot')?.getBoundingClientRect().height ?? 0
  root.style.setProperty('--topbar-h', `${Math.round(top)}px`)
  root.style.setProperty('--header-h', `${Math.round(top + slot)}px`)
}

function useMeasure(id: string) {
  useLayoutEffect(() => {
    const el = document.getElementById(id)
    if (!el) return
    publish()
    const ro = new ResizeObserver(publish)
    ro.observe(el)
    return () => { ro.disconnect(); document.documentElement.style.removeProperty('--header-h'); document.documentElement.style.removeProperty('--topbar-h') }
  }, [id])
}

/**
 * The logo bar across the top. It stays fixed while the page scrolls. The section list starts right under it and runs to the bottom,
 * so the page's own info bar (HeaderSlot) sits beside the section list, not above it.
 */
export function HeaderShell({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useMeasure('lb-topbar-shell')
  return <div className="lb-header" id="lb-topbar-shell" ref={ref}>{children}</div>
}

/**
 * Where the page's PageHeader draws its info bar and quick bar: a full-width block right under the logo bar, sticky like the logo bar, so the
 * three bars move and stay together. The section list and the page start below it. It is the same colour as the logo bar. Its height is
 * published (with the logo bar's) as --header-h so the section list, the scene list and "go to a scene" leave room for it.
 */
export function HeaderSlot({ flat }: { flat?: boolean } = {}) {
  useMeasure('lb-header-slot')
  return (
    <div className={'lb-slot-hold' + (flat ? ' lb-slot-hold--flat' : '')}>
      <div id="lb-header-slot" className="lb-header lb-header--slot" />
    </div>
  )
}
