/** A person's picture as a circle. With no picture, their initials. A tap on a picture asks the page to show it over the page. */
export function PersonPhoto({ name, src, size = 40, onOpen }: { name: string; src?: string; size?: number; onOpen?: () => void }) {
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?'
  const style = { width: size, height: size, fontSize: Math.round(size * 0.4) }
  const body = src ? <img src={src} alt="" loading="lazy" /> : <span aria-hidden="true">{initials}</span>
  if (src && onOpen) {
    return (
      <span className="lb-pphoto is-click" role="button" tabIndex={0} style={style} aria-label={`Open the picture of ${name || 'this person'}`}
        onClick={(e) => { e.stopPropagation(); onOpen() }} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); onOpen() } }}>{body}</span>
    )
  }
  return <span className="lb-pphoto" style={style}>{body}</span>
}
