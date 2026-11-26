import { useLayoutEffect, useRef, useState, type PointerEvent as RPointerEvent, type ReactNode } from 'react'
import { NUMBERED, SHAPES, nextFixtureNo, shapeInfo, type Shape, type ShapeType } from '../lib/lighting'
import { newId } from '../lib/rowsSync'
import { DrawInputToggle } from './DrawInputToggle'
import { Icon } from './ui'
import { drawAllowed } from '../lib/penMode'
import { PEN_COLORS, PEN_DEFAULT } from '../lib/penColors'

const MAX_PEN = 400
const PEN_WIDTHS = [['Thin', 3], ['Medium', 6], ['Thick', 12]] as const
const isPen = (s: Shape) => s.t === 'pen'

const W = 1000, H = 700, SNAP = 12.5
const snap = (v: number) => Math.round(v / SNAP) * SNAP
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

/** One symbol, drawn pointing up (towards the top of the page); the shape's rotation turns it. */
function Glyph({ s }: { s: Shape }): ReactNode {
  const beam = <path d="M-12 -10 L-26 -38 L26 -38 L12 -10 Z" fill="none" stroke="currentColor" strokeWidth="1.5" strokeDasharray="4 3" />
  switch (s.t) {
    case 'camera': return <g><rect x="-14" y="-10" width="28" height="22" rx="3" fill="#fff" stroke="currentColor" strokeWidth="2.5" /><path d="M-9 -10 L0 -26 L9 -10" fill="#fff" stroke="currentColor" strokeWidth="2.5" /></g>
    case 'actor': return <g><circle r="13" fill="#fff" stroke="currentColor" strokeWidth="2.5" /><path d="M-6 -3 L6 -3 M0 -3 L0 9" stroke="currentColor" strokeWidth="2.5" /></g>
    case 'fresnel': return <g>{beam}<circle r="12" fill="#fff" stroke="currentColor" strokeWidth="2.5" /><circle r="4" fill="currentColor" /></g>
    case 'openface': return <g>{beam}<rect x="-13" y="-9" width="26" height="18" rx="3" fill="#fff" stroke="currentColor" strokeWidth="2.5" /><path d="M-13 -9 L13 9 M13 -9 L-13 9" stroke="currentColor" strokeWidth="1.5" /></g>
    case 'led': return <g><path d="M-22 -34 L22 -34" stroke="currentColor" strokeWidth="1.5" strokeDasharray="4 3" /><rect x="-22" y="-8" width="44" height="12" rx="2" fill="#fff" stroke="currentColor" strokeWidth="2.5" /><path d="M-14 -4 L14 -4 M-14 0 L14 0" stroke="currentColor" strokeWidth="1.5" /></g>
    case 'softbox': return <g><path d="M-10 6 L-24 -26 L24 -26 L10 6 Z" fill="#fff" stroke="currentColor" strokeWidth="2.5" /><rect x="-8" y="6" width="16" height="9" fill="#fff" stroke="currentColor" strokeWidth="2.5" /></g>
    case 'hmi': return <g>{beam}<rect x="-14" y="-10" width="28" height="20" rx="3" fill="#fff" stroke="currentColor" strokeWidth="2.5" /><text x="0" y="5" textAnchor="middle" fontSize="13" fontWeight="800">H</text></g>
    case 'practical': return <g><circle r="9" fill="#fff" stroke="currentColor" strokeWidth="2.5" /><path d="M0 -17 V-13 M0 13 V17 M-17 0 H-13 M13 0 H17 M-12 -12 L-9 -9 M12 12 L9 9 M-12 12 L-9 9 M12 -12 L9 -9" stroke="currentColor" strokeWidth="1.5" /></g>
    default: return null
  }
}

function LineShape({ s }: { s: Shape }) {
  const x2 = s.x2 ?? s.x + 120, y2 = s.y2 ?? s.y
  const base = { x1: s.x, y1: s.y, x2, y2 }
  switch (s.t) {
    case 'wall': return <line {...base} stroke="currentColor" strokeWidth="9" strokeLinecap="square" />
    case 'door': return <g><line {...base} stroke="#fff" strokeWidth="9" /><line {...base} stroke="currentColor" strokeWidth="2" strokeDasharray="6 4" /></g>
    case 'window': return <g><line {...base} stroke="currentColor" strokeWidth="9" /><line {...base} stroke="#fff" strokeWidth="4" /></g>
    case 'flag': return <line {...base} stroke="currentColor" strokeWidth="6" strokeLinecap="round" />
    case 'diffusion': return <line {...base} stroke="currentColor" strokeWidth="5" strokeDasharray="3 5" />
    case 'bounce': return <g><line {...base} stroke="currentColor" strokeWidth="5" /><line {...base} stroke="#fff" strokeWidth="2" strokeDasharray="8 6" /></g>
    case 'tube': return <line {...base} stroke="currentColor" strokeWidth="10" strokeLinecap="round" opacity="0.85" />
    case 'arrow': return <g><line {...base} stroke="currentColor" strokeWidth="3" markerEnd="url(#arrowhead)" /></g>
    default: return null
  }
}

/**
 * The lighting diagram drawing: a grid you place symbols on (camera, actors, lights, flags, walls, doors, furniture, arrows, text), move by
 * dragging, turn, name and delete. Works with a mouse, a finger or a pencil (pointer events). The shapes are saved as a list.
 * Lights carry a number; `onNumbered` is told when one is placed so the page can add its row to the fixture key.
 */
export function DiagramCanvas({ shapes, onChange, disabled, scale, northDeg, onNumbered }: {
  shapes: Shape[]; onChange: (s: Shape[]) => void; disabled?: boolean; scale: string; northDeg: number; onNumbered?: (s: Shape) => void
}) {
  const [tool, setTool] = useState<'select' | 'pen' | 'eraser' | ShapeType>('select')
  const [color, setColor] = useState(PEN_DEFAULT)
  const [pw, setPw] = useState<number>(PEN_WIDTHS[1][1])
  const pen = useRef<string | null>(null)   // id of the stroke being drawn
  const [sel, setSel] = useState<string | null>(null)
  const svg = useRef<SVGSVGElement>(null)
  const drag = useRef<{ id: string; mode: 'move' | 'a' | 'b' | 'size'; ox: number; oy: number; orig: Shape } | null>(null)
  const selected = shapes.find((s) => s.id === sel && !isPen(s)) ?? null
  const strokes = shapes.filter(isPen)

  const toPoint = (e: { clientX: number; clientY: number }) => {
    const el = svg.current!, pt = el.createSVGPoint()
    pt.x = e.clientX; pt.y = e.clientY
    const p = pt.matrixTransform(el.getScreenCTM()!.inverse())
    return { x: clamp(p.x, 0, W), y: clamp(p.y, 0, H) }
  }
  const patch = (id: string, p: Partial<Shape>) => onChange(shapes.map((s) => (s.id === id ? { ...s, ...p } : s)))

  const eraseAt = (x: number, y: number) => {
    const hit = (s: Shape) => isPen(s) && (s.pts ?? []).some(([px, py]) => Math.hypot(px - x, py - y) < 16)
    if (shapes.some(hit)) onChange(shapes.filter((s) => !hit(s)))
  }
  const lastType = useRef('')
  function place(e: RPointerEvent<SVGSVGElement>) {
    if (disabled || tool === 'select') return
    if (!drawAllowed(e)) return   // a resting palm or knuckle
    // a pen touching down after a finger stroke began: that was a palm, so take the stroke back
    if (e.pointerType === 'pen' && pen.current && pen.current !== 'erase' && lastType.current === 'touch') { const id = pen.current; pen.current = null; onChange(shapes.filter((s) => s.id !== id)); return }
    lastType.current = e.pointerType
    const { x, y } = toPoint(e)
    if (tool === 'pen') {
      if (shapes.filter(isPen).length >= MAX_PEN) return
      svg.current?.setPointerCapture(e.pointerId)
      const s: Shape = { id: newId(), t: 'pen', x: 0, y: 0, pts: [[Math.round(x), Math.round(y)]], c: color, sw: pw }
      pen.current = s.id; onChange([...shapes, s]); setSel(null)
      return
    }
    if (tool === 'eraser') { svg.current?.setPointerCapture(e.pointerId); pen.current = 'erase'; eraseAt(x, y); return }
    const info = shapeInfo(tool)
    const s: Shape = { id: newId(), t: tool, x: snap(x), y: snap(y), r: 0 }
    if (info.kind === 'line') { s.x2 = clamp(snap(x) + 125, 0, W); s.y2 = snap(y) }
    if (info.kind === 'box') { s.w = 100; s.h = 60 }
    if (info.kind === 'text') s.label = 'Text'
    if (NUMBERED.includes(tool)) s.n = nextFixtureNo(shapes)
    onChange([...shapes, s]); setSel(s.id); setTool('select')
    if (s.n) onNumbered?.(s)
  }
  function down(e: RPointerEvent, s: Shape, mode: 'move' | 'a' | 'b' | 'size') {
    if (disabled || tool !== 'select') return
    e.stopPropagation()
    if (!drawAllowed(e)) return
    svg.current?.setPointerCapture(e.pointerId)
    const p = toPoint(e)
    drag.current = { id: s.id, mode, ox: p.x, oy: p.y, orig: s }
    setSel(s.id)
  }
  function move(e: RPointerEvent<SVGSVGElement>) {
    if (pen.current) {
      const { x, y } = toPoint(e)
      if (pen.current === 'erase') { eraseAt(x, y); return }
      const id = pen.current
      onChange(shapes.map((s) => {
        if (s.id !== id || !s.pts) return s
        const [lx, ly] = s.pts[s.pts.length - 1]
        return Math.hypot(x - lx, y - ly) < 3 || s.pts.length > 1500 ? s : { ...s, pts: [...s.pts, [Math.round(x), Math.round(y)]] }
      }))
      return
    }
    const d = drag.current
    if (!d) return
    const p = toPoint(e), dx = p.x - d.ox, dy = p.y - d.oy, o = d.orig
    if (d.mode === 'move') patch(d.id, { x: snap(o.x + dx), y: snap(o.y + dy), ...(o.x2 !== undefined ? { x2: snap((o.x2 ?? 0) + dx), y2: snap((o.y2 ?? 0) + dy) } : {}) })
    else if (d.mode === 'a') patch(d.id, { x: snap(o.x + dx), y: snap(o.y + dy) })
    else if (d.mode === 'b') patch(d.id, { x2: snap((o.x2 ?? o.x) + dx), y2: snap((o.y2 ?? o.y) + dy) })
    else patch(d.id, { w: Math.max(25, snap((o.w ?? 100) + dx)), h: Math.max(25, snap((o.h ?? 60) + dy)) })
  }
  const up = () => { drag.current = null; pen.current = null }
  const turn = (by: number) => selected && patch(selected.id, { r: (((selected.r ?? 0) + by) % 360 + 360) % 360 })
  const remove = () => { if (selected) { onChange(shapes.filter((s) => s.id !== selected.id)); setSel(null) } }
  const copy = () => { if (selected) { const c: Shape = { ...selected, id: newId(), x: selected.x + 25, y: selected.y + 25, ...(selected.x2 !== undefined ? { x2: (selected.x2 ?? 0) + 25, y2: (selected.y2 ?? 0) + 25 } : {}) }; if (NUMBERED.includes(c.t)) { c.n = nextFixtureNo(shapes); onNumbered?.(c) } onChange([...shapes, c]); setSel(c.id) } }

  // Where the glass bar pops out: just right of the selected item (left of it near the right edge), in the drawing box's own pixels.
  const [bar, setBar] = useState<{ left: number; top: number; flip: boolean } | null>(null)
  const wrap = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = svg.current, box = wrap.current
    if (!selected || disabled || !el || !box) { setBar(null); return }
    const info = shapeInfo(selected.t)
    const x1 = selected.x, y1 = selected.y, x2 = selected.x2 ?? x1, y2 = selected.y2 ?? y1
    const right = info.kind === 'line' ? Math.max(x1, x2) + 14 : info.kind === 'box' ? x1 + (selected.w ?? 100) + 14 : x1 + 36
    const left = info.kind === 'line' ? Math.min(x1, x2) - 14 : x1 - 36
    const midY = info.kind === 'line' ? (y1 + y2) / 2 : info.kind === 'box' ? y1 + (selected.h ?? 60) / 2 : y1
    const flip = right > W - 80
    const m = el.getScreenCTM(), r = box.getBoundingClientRect()
    if (!m) return
    const pt = el.createSVGPoint(); pt.x = flip ? left : right; pt.y = Math.min(H - 70, Math.max(70, midY))
    const c = pt.matrixTransform(m)
    setBar({ left: c.x - r.left, top: c.y - r.top, flip })
  }, [selected, disabled])
  const groups = ['Film', 'Lights', 'Grip', 'Set'] as const
  return (
    <div className="lb-drawwrap">
      {!disabled && (
        <div className="lb-drawtools" role="group" aria-label="Drawing tools">
          <button type="button" className="lb-btn" aria-pressed={tool === 'select'} onClick={() => setTool('select')}>Select and move</button>
          {groups.map((g) => (
            <span key={g} className="lb-row" style={{ gap: 4 }}>
              <span className="lb-caption">{g}</span>
              {SHAPES.filter((s) => s.group === g).map((s) => <button key={s.t} type="button" className="lb-btn" aria-pressed={tool === s.t} onClick={() => setTool(tool === s.t ? 'select' : s.t)}>{s.label}</button>)}
            </span>
          ))}
          <span className="lb-row" style={{ gap: 4 }}>
            <span className="lb-caption">Draw</span>
            <button type="button" className="lb-btn" aria-pressed={tool === 'pen'} onClick={() => setTool(tool === 'pen' ? 'select' : 'pen')}>Pen</button>
            <button type="button" className="lb-btn" aria-pressed={tool === 'eraser'} onClick={() => setTool(tool === 'eraser' ? 'select' : 'eraser')}>Eraser</button>
            {tool === 'pen' && <>
              {PEN_WIDTHS.map(([l, w]) => <button key={w} type="button" className="lb-btn" aria-pressed={pw === w} onClick={() => setPw(w)}>{l}</button>)}
            </>}
            <button type="button" className="lb-btn" disabled={!strokes.length} onClick={() => onChange(shapes.filter((x) => x.id !== strokes[strokes.length - 1].id))}>Undo stroke</button>
            <button type="button" className="lb-btn" disabled={!strokes.length} onClick={() => onChange(shapes.filter((s) => !isPen(s)))}>Clear drawing</button>
            {tool === 'pen' && <>
              {PEN_COLORS.map((c) => <button key={c} type="button" className="lb-swatch" aria-label={`Pen colour ${c}`} aria-pressed={color === c} style={{ background: c }} onClick={() => setColor(c)} />)}
            </>}
            <DrawInputToggle />
          </span>
        </div>
      )}
      {!disabled && <p className="lb-caption" role="status">{tool === 'pen' ? 'Draw on the plan with a pencil, a finger (if allowed) or the mouse.' : tool === 'eraser' ? 'Drag across a pen stroke to rub it out. Symbols are not touched; use Select and Delete for those.' : tool === 'select' ? 'Pick a symbol above, then tap the drawing to place it. Tap a symbol to move, turn or name it.' : `Tap the drawing to place: ${shapeInfo(tool).label}.`}</p>}
      <div className="lb-drawbox" ref={wrap}>
      <svg ref={svg} className="lb-drawsvg" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Lighting diagram drawing" onPointerDown={(e) => { if (tool === 'select') setSel(null); else place(e) }} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
        style={{ color: 'var(--ink)', cursor: tool === 'select' ? 'default' : 'crosshair' }}>
        <defs>
          <pattern id="dg-grid" width="25" height="25" patternUnits="userSpaceOnUse"><path d="M25 0H0V25" fill="none" stroke="currentColor" strokeOpacity=".12" strokeWidth="1" /></pattern>
          <pattern id="dg-grid-big" width="100" height="100" patternUnits="userSpaceOnUse"><path d="M100 0H0V100" fill="none" stroke="currentColor" strokeOpacity=".25" strokeWidth="1.2" /></pattern>
          <marker id="arrowhead" markerWidth="10" markerHeight="8" refX="9" refY="4" orient="auto"><path d="M0 0 L10 4 L0 8 Z" fill="currentColor" /></marker>
        </defs>
        <rect width={W} height={H} fill="url(#dg-grid)" /><rect width={W} height={H} fill="url(#dg-grid-big)" />
        <g transform={`translate(950 62) rotate(${northDeg})`} aria-label="North"><path d="M0 -30 L9 8 L0 0 L-9 8 Z" fill="currentColor" /><text x="0" y="26" textAnchor="middle" fontSize="16" fontWeight="800" transform={`rotate(${-northDeg} 0 22)`}>N</text></g>
        <text x="16" y={H - 14} fontSize="15" fontWeight="700">{scale ? `Scale: ${scale}` : 'Each large square is 4 small squares'}</text>
        {shapes.filter((s) => !isPen(s)).map((s) => {
          const info = shapeInfo(s.t), isSel = s.id === sel
          const a = { x: s.x, y: s.y }, b = { x: s.x2 ?? s.x + 120, y: s.y2 ?? s.y }
          if (info.kind === 'line') {
            const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2
            return (
              <g key={s.id} style={{ color: isSel ? '#2f6bff' : 'var(--ink)' }}>
                <LineShape s={s} />
                <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="transparent" strokeWidth="26" style={{ cursor: disabled ? 'default' : 'move' }} onPointerDown={(e) => down(e, s, 'move')} />
                {s.n ? <text x={mx} y={my - 14} textAnchor="middle" fontSize="15" fontWeight="800">{s.n}</text> : null}
                {s.label ? <text x={mx} y={my + 22} textAnchor="middle" fontSize="14">{s.label}</text> : null}
                {isSel && !disabled && <>
                  <circle cx={a.x} cy={a.y} r="9" fill="#fff" stroke="#2f6bff" strokeWidth="3" style={{ cursor: 'grab' }} onPointerDown={(e) => down(e, s, 'a')} />
                  <circle cx={b.x} cy={b.y} r="9" fill="#fff" stroke="#2f6bff" strokeWidth="3" style={{ cursor: 'grab' }} onPointerDown={(e) => down(e, s, 'b')} />
                </>}
              </g>
            )
          }
          if (info.kind === 'box') {
            const w = s.w ?? 100, h = s.h ?? 60
            return (
              <g key={s.id} style={{ color: isSel ? '#2f6bff' : 'var(--ink)' }}>
                <rect x={s.x} y={s.y} width={w} height={h} rx="4" fill="#fff" fillOpacity=".6" stroke="currentColor" strokeWidth="2.5" style={{ cursor: disabled ? 'default' : 'move' }} onPointerDown={(e) => down(e, s, 'move')} />
                {s.label ? <text x={s.x + w / 2} y={s.y + h / 2 + 5} textAnchor="middle" fontSize="14">{s.label}</text> : null}
                {isSel && !disabled && <circle cx={s.x + w} cy={s.y + h} r="9" fill="#fff" stroke="#2f6bff" strokeWidth="3" style={{ cursor: 'nwse-resize' }} onPointerDown={(e) => down(e, s, 'size')} />}
              </g>
            )
          }
          if (info.kind === 'text') {
            return (
              <g key={s.id} style={{ color: isSel ? '#2f6bff' : 'var(--ink)' }}>
                <text x={s.x} y={s.y} fontSize="20" fontWeight="700" style={{ fill: isSel ? '#2f6bff' : undefined, pointerEvents: 'none' }}>{s.label || 'Text'}</text>
                <rect x={s.x - 4} y={s.y - 22} width={Math.max(40, (s.label?.length ?? 4) * 11)} height="30" fill="transparent" style={{ cursor: disabled ? 'default' : 'move' }} onPointerDown={(e) => down(e, s, 'move')} />
              </g>
            )
          }
          return (
            <g key={s.id} transform={`translate(${s.x} ${s.y})`} style={{ color: isSel ? '#2f6bff' : 'var(--ink)' }}>
              <g transform={`rotate(${s.r ?? 0})`}><Glyph s={s} /></g>
              {s.n ? <g><circle cx="20" cy="-20" r="10" fill="currentColor" /><text x="20" y="-15.5" textAnchor="middle" fontSize="13" fontWeight="800" style={{ fill: '#fff' }}>{s.n}</text></g> : null}
              {s.label ? <text x="0" y="36" textAnchor="middle" fontSize="14">{s.label}</text> : null}
              {isSel && <circle r="32" fill="none" stroke="#2f6bff" strokeWidth="2" strokeDasharray="5 4" />}
              <circle r="30" fill="transparent" style={{ cursor: disabled ? 'default' : 'move' }} onPointerDown={(e) => down(e, s, 'move')} />
            </g>
          )
        })}
        {strokes.map((s) => {
          const pts = s.pts ?? []
          const d = pts.length === 1 ? `M${pts[0][0]} ${pts[0][1]} l.1 0` : pts.map(([px, py], i) => `${i ? 'L' : 'M'}${px} ${py}`).join(' ')
          const ink = !s.c || s.c === PEN_DEFAULT
          return <path key={s.id} d={d} fill="none" stroke={ink ? 'currentColor' : s.c} strokeWidth={s.sw ?? 6} strokeLinecap="round" strokeLinejoin="round" style={{ pointerEvents: 'none' }} />
        })}
      </svg>
      {selected && !disabled && bar && (
        <div className={'lb-glassbar' + (bar.flip ? ' is-flip' : '')} style={{ left: bar.left, top: bar.top }} role="toolbar" aria-orientation="vertical" aria-label={`${shapeInfo(selected.t).label}${selected.n ? ` ${selected.n}` : ''}`}>
          {shapeInfo(selected.t).kind === 'symbol' && <>
            <button type="button" aria-label="Turn left" title="Turn left" onClick={() => turn(-15)}><Icon name="turnleft" /></button>
            <button type="button" aria-label="Turn right" title="Turn right" onClick={() => turn(15)}><Icon name="turnright" /></button>
          </>}
          <button type="button" aria-label="Copy" title="Copy" onClick={copy}><Icon name="copy" /></button>
          <button type="button" className="is-danger" aria-label="Delete" title="Delete" onClick={remove}><Icon name="trash" /></button>
          <button type="button" className="is-danger" aria-label="Close" title="Close" onClick={() => setSel(null)}><Icon name="cross" /></button>
        </div>
      )}
      </div>
      {selected && !disabled && (
        <div className="lb-drawsel" role="group" aria-label="Selected symbol">
          <strong>{shapeInfo(selected.t).label}{selected.n ? ` ${selected.n}` : ''}</strong>
          <input className="lb-input" aria-label="Label" placeholder="Label" maxLength={40} value={selected.label ?? ''} onChange={(e) => patch(selected.id, { label: e.target.value })} />
        </div>
      )}
    </div>
  )
}
