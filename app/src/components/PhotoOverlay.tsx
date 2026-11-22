import { Dialog } from './ui'

/** A picture shown over the page (not full screen): tap outside, the picture or Close, or press Escape, to put it away. */
export function PhotoOverlay({ src, alt, onClose }: { src: string; alt: string; onClose: () => void }) {
  return (
    <Dialog title={alt} onClose={onClose} bare wide>
      <button type="button" className="lb-photo-over" onClick={onClose} aria-label="Close the picture"><img src={src} alt={alt} /></button>
      <div className="lb-row" style={{ justifyContent: 'space-between' }}><span className="lb-caption">{alt}</span><button className="lb-btn" onClick={onClose}>Close</button></div>
    </Dialog>
  )
}
