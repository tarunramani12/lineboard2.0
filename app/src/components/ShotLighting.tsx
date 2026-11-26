import { useMemo, useState } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import type { Ctx } from './ProjectLayout'
import { Badge } from './ui'
import { DiagramCanvas } from './DiagramCanvas'
import { DiagramDialog } from '../pages/Lighting'
import { useScenes } from '../lib/project'
import { sceneChoices } from '../lib/props'
import type { Fixture, Practical } from '../lib/lighting'
import type { useShotContext } from './ShotContext'

type ShotCtx = ReturnType<typeof useShotContext>

/**
 * The lighting diagrams of the shot's scene, drawn small. Someone who may edit Lighting and grip gets an Edit button beside each
 * drawing (and Add a diagram): it opens the diagram on a full page, and closing it comes back to the shot window.
 * Everyone else sees the drawing read only. `fixtures` adds the fixture key under each drawing.
 */
export function ShotLighting({ s, fixtures: showKey, onEditing }: { s: ShotCtx; fixtures?: boolean; onEditing?: (open: boolean) => void }) {
  const { pid } = useOutletContext<Ctx>()
  const qc = useQueryClient()
  const scenesQ = useScenes(pid)
  const sceneOptions = useMemo(() => sceneChoices((scenesQ.data ?? []).filter((x) => x.status === 'active')), [scenesQ.data])
  const [open, setOpen] = useState<{ id: string | null } | null>(null)
  const toggle = (v: { id: string | null } | null) => { setOpen(v); onEditing?.(v !== null) }
  const cell = { padding: '8px', whiteSpace: 'nowrap' as const, fontSize: 14 }
  const canEdit = s.edit.lighting
  const openDiagram = open?.id ? s.diagrams.find((d) => d.id === open.id) ?? null : null
  return (
    <>
      <section className="lb-stack" style={{ gap: 8 }}>
        <div className="lb-spread">
          <span className="lb-label">Lighting diagram{s.diagrams.length === 1 ? '' : 's'} {s.diagrams.length}</span>
          {canEdit ? <button type="button" className="lb-btn lb-btn--sm" onClick={() => toggle({ id: null })}>Add a diagram</button> : <Link className="lb-btn lb-btn--sm" to="../lighting/diagrams">Open</Link>}
        </div>
        {s.diagrams.length === 0 ? <p className="lb-caption">No lighting diagram is drawn for this scene yet.</p> : s.diagrams.map((d) => {
          const fixtures = s.lightData?.fixtures.get(d.id) ?? []
          const facts = [d.title, d.set_room, d.int_ext && d.int_ext.toUpperCase(), d.day_night && d.day_night.toUpperCase(), d.colour_temp && `${d.colour_temp} K`, d.key_stop && `Key stop ${d.key_stop}`, d.contrast_ratio && `Contrast ${d.contrast_ratio}`].filter(Boolean).join(' · ')
          return (
            <div key={d.id} className="lb-stack" style={{ gap: 6 }}>
              <div>
                <span className="lb-body-strong">{facts || 'Lighting diagram'} {!canEdit && <Badge kind="plain">Read only</Badge>}</span>
              </div>
              <div className="lb-shotframe">
                <DiagramCanvas shapes={d.shapes} onChange={() => undefined} disabled scale={d.scale} northDeg={d.north_deg} />
                <button type="button" className={'lb-btn lb-btn--sm' + (canEdit ? ' lb-btn--primary' : '')} onClick={() => toggle({ id: d.id })}>{canEdit ? 'Edit' : 'View'}</button>
              </div>
              {showKey && fixtures.length > 0 && (
                <div className="lb-scroll-x lb-rows">
                  <table aria-label="Fixture key">
                    <thead><tr>{['No.', 'Fixture', 'Role', 'W', 'Position', 'Intensity', 'Gel', 'Diffusion'].map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead>
                    <tbody>{fixtures.map((f) => <tr key={f.id}><td style={cell}>{f.no}</td><td style={cell}>{f.fixture_type}</td><td style={cell}>{f.role}</td><td style={cell}>{f.power_w}</td><td style={cell}>{f.place}</td><td style={cell}>{f.intensity}</td><td style={cell}>{f.gel}</td><td style={cell}>{f.diffusion}</td></tr>)}</tbody>
                  </table>
                </div>
              )}
              {showKey && d.notes && <span className="lb-bdtext">{d.notes}</span>}
            </div>
          )
        })}
      </section>
      {open && (open.id === null || openDiagram) && (
        <DiagramDialog key={open.id ?? 'new'} pid={pid} diagram={openDiagram}
          fixtures={openDiagram ? s.lightData?.fixtures.get(openDiagram.id) ?? [] : [] as Fixture[]} practicals={openDiagram ? s.lightData?.practicals.get(openDiagram.id) ?? [] : [] as Practical[]}
          sceneOptions={sceneOptions} defaultScene={s.sceneId} onClose={() => toggle(null)} onSaved={() => { void qc.invalidateQueries({ queryKey: ['lighting', pid] }) }} />
      )}
    </>
  )
}
