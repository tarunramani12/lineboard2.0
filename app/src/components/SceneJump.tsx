import { useRef, useState } from 'react'
import type { Scene } from '../lib/types'
import { Dropdown, Icon, SceneChip } from './ui'

/** Scroll to a scene's block on the page (blocks carry id="scene-<id>"; the CSS leaves room for the fixed header). */
export function goToScene(id: string) {
  document.getElementById('scene-' + id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

/** A quick-bar button that lists the scenes and jumps to the one you pick. */
export function SceneJump({ scenes }: { scenes: Scene[] }) {
  const [open, setOpen] = useState(false)
  const btn = useRef<HTMLButtonElement>(null)
  if (scenes.length === 0) return null
  return (
    <>
      <button ref={btn} type="button" className="lb-btn lb-btn--icon" aria-label="Go to a scene" title="Go to a scene" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}><Icon name="scenes" /></button>
      {open && (
        <Dropdown anchor={btn.current} label="Go to a scene" align="left" wide onClose={() => setOpen(false)}>
          {scenes.map((s, i) => (
            <button key={s.id} role="menuitem" type="button" className="lb-dditem lb-dditem--scene" onClick={() => { setOpen(false); setTimeout(() => goToScene(s.id), 50) }}>
              <SceneChip n={s.display_number} position={i + 1} omitted={s.status === 'omitted'} />
              <span>{s.heading || 'No heading yet'}</span>
            </button>
          ))}
        </Dropdown>
      )}
    </>
  )
}
