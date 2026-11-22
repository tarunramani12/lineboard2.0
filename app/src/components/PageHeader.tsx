import { useLayoutEffect, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { PageMenu, type MenuItem } from './ui'

const slotNow = () => (typeof document === 'undefined' ? null : document.getElementById('lb-header-slot'))

/**
 * The page's own part of the header: an info bar and, when the page has quick actions, a quick bar under it. They are drawn into the
 * header block (HeaderShell), so they are one seamless colour with the top bar and fixed while the page scrolls.
 *  - info bar: the page name and only the facts that matter (`info`). It shows information only, no buttons.
 *  - quick bar: the quick buttons such as search, go to a scene, collapse all, zoom (`quick`) and, at its right end, the hamburger
 *    that holds every action of the page (`menu`).
 * Without a header block around (it should not happen) it draws itself in place.
 */
export function PageHeader({ title, info, menu, quick }: { title: string; info?: ReactNode; menu?: MenuItem[]; quick?: ReactNode }) {
  const [slot, setSlot] = useState<HTMLElement | null>(slotNow)
  useLayoutEffect(() => { setSlot(slotNow()) }, [])
  const hasMenu = Boolean(menu?.some((i) => !i.hidden))
  const bars = (
    <>
      <div className="lb-infobar">
        <h1 className="lb-title">{title}</h1>
        <div className="lb-infochips">{info}</div>
      </div>
      {(quick || hasMenu) && <div className="lb-quickbar">{quick}{hasMenu && <span className="lb-quickmenu"><PageMenu label={`${title} actions`} items={menu!} /></span>}</div>}
    </>
  )
  return slot ? createPortal(bars, slot) : <div className="lb-header lb-header--inline">{bars}</div>
}
