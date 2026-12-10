import { useMemo, useState, type ReactNode } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import type { Ctx } from './ProjectLayout'
import { Badge, Icon } from './ui'
import { PersonPhoto } from './PersonPhoto'
import { PhotoOverlay } from './PhotoOverlay'
import { useMoodUrls } from '../lib/bible'
import { useBreakdown } from '../lib/breakdown'
import { useCallSheets } from '../lib/callsheets'
import { displayName, useCastCrew, usePeopleUrls, type CrewRow } from '../lib/castcrew'
import { useItems } from '../lib/items'
import { openInMapsUrl, useLocationUrls, useLocations } from '../lib/locations'
import { useMoodBoards } from '../lib/moodboard'
import { teamName, useContUrls, useContinuity } from '../lib/continuity'
import { minutesText, useLookUrls, useMakeupHair } from '../lib/makeupHair'
import { levelFor } from '../lib/project'
import { useProps } from '../lib/props'
import { LOOK_BOXES, NEEDS_BOXES, filledBoxes, sceneContext, type SceneContext } from '../lib/sceneContext'
import { formatDate, useScheduleData } from '../lib/schedule'
import type { Scene } from '../lib/types'
import type { Look } from '../lib/makeupHair'
import { takeCount, takesForScene, useCameraReports } from '../lib/camera'
import { diagramsForScene, useLighting } from '../lib/lighting'
import { ShotLighting } from './ShotLighting'
import { canPickFor, useSetPicks, useShotPicks, type PickKind } from '../lib/shotPicks'

export type ContextTab = 'people' | 'makeup' | 'where' | 'needs' | 'look' | 'continuity' | 'camera' | 'lighting'

/** What the four context tabs need, read live from the tables the other pages own. Nothing is stored on the shot. */
export function useShotContext(scene: Scene, shot: { id: string; scene_id: string; position: number } | null, readOnly = false) {
  const { b, pid } = useOutletContext<Ctx>()
  const people = useCastCrew(pid, false).data
  const locations = useLocations(pid).data
  const props = useProps(pid).data
  const gear = useItems(pid, 'equipment', false).data
  const boards = useMoodBoards(pid).data
  const schedule = useScheduleData(pid).data
  const breakdown = useBreakdown(pid).data?.forms.get(scene.id)
  const sheets = useCallSheets(pid, false).data
  const seeMakeup = levelFor(b, 'makeup_hair') !== 'none'
  const looks = useMakeupHair(pid, seeMakeup).data
  const seeCont = levelFor(b, 'continuity') !== 'none'
  const continuity = useContinuity(pid, seeCont).data
  // Camera and Lighting: only what is filled in for this scene (the camera report's takes, the lighting diagrams). Not the camera test or either gear list.
  const seeCamera = levelFor(b, 'camera') !== 'none'
  const cameraData = useCameraReports(pid, seeCamera).data
  const camera = useMemo(() => takesForScene(cameraData, scene.id), [cameraData, scene.id])
  const seeLighting = levelFor(b, 'lighting') !== 'none'
  const lighting = useLighting(pid, seeLighting).data
  const diagrams = useMemo(() => diagramsForScene(lighting, scene.id), [lighting, scene.id])
  const picksQ = useShotPicks(pid).data
  const myPicks = shot?.id ? picksQ?.get(shot.id) : undefined
  const setPicks = useSetPicks(pid)
  const see = {
    makeup: seeMakeup, continuity: seeCont,
    people: levelFor(b, 'cast_crew') !== 'none',
    locations: levelFor(b, 'locations') !== 'none',
    schedule: levelFor(b, 'schedule') !== 'none',
    props: levelFor(b, 'props') !== 'none',
    gear: levelFor(b, 'equipment') !== 'none',
    mood: levelFor(b, 'moodboard') !== 'none',
    breakdown: levelFor(b, 'breakdown') !== 'none',
  }
  const ctx = useMemo<SceneContext>(() => sceneContext({
    sceneId: scene.id, shot: shot ?? { id: '', scene_id: scene.id, position: 0 },
    people: see.people ? people : undefined, locations: see.locations ? locations : undefined,
    props: see.props ? props : undefined, gear: see.gear ? gear : undefined, boards: see.mood ? boards : undefined,
    schedule: see.schedule ? schedule : undefined, breakdown: see.breakdown ? breakdown : undefined,
    looks: see.makeup ? looks : undefined, continuity: see.continuity ? continuity : undefined, picks: myPicks,
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [scene.id, shot?.id, myPicks, people, locations, props, gear, boards, schedule, breakdown, looks, continuity, see.continuity, see.makeup, see.people, see.locations, see.props, see.gear, see.mood, see.schedule, see.breakdown])
  const generalCall = useMemo(() => {
    if (!ctx.when || !sheets) return ''
    const sheet = sheets.sheets.get(ctx.when.day.id)
    const revs = sheet ? sheets.revisions.get(sheet.id) ?? [] : []
    return revs[revs.length - 1]?.snapshot.general_call ?? ''
  }, [ctx.when, sheets])
  const needsBoxes = filledBoxes(ctx.breakdown, NEEDS_BOXES), lookBoxes = filledBoxes(ctx.breakdown, LOOK_BOXES)
  const counts: Record<ContextTab, number> = {
    people: ctx.cast.length,
    makeup: ctx.looks.reduce((n, g) => n + g.looks.length, 0),
    where: ctx.locations.length + (ctx.when ? 1 : 0),
    needs: ctx.props.length + ctx.gear.length + needsBoxes.length,
    look: ctx.boards.length + lookBoxes.length,
    continuity: ctx.continuity.length,
    camera: takeCount(camera),
    lighting: diagrams.length,
  }
  const mayEdit = (key: Parameters<typeof levelFor>[1]) => !readOnly && levelFor(b, key) === 'edit'
  const visible: Record<ContextTab, boolean> = {
    people: see.people, makeup: see.makeup, where: see.locations || see.schedule, needs: see.props || see.gear || see.breakdown, look: see.mood || see.breakdown, continuity: see.continuity,
    camera: seeCamera && counts.camera > 0, lighting: seeLighting && (counts.lighting > 0 || mayEdit('lighting')),
  }
  // Who gets an Edit button in each part: those who may edit that department (the same rule the department's own page uses).
  const edit = {
    people: mayEdit('cast_crew'), makeup: mayEdit('makeup_hair'), locations: mayEdit('locations'), schedule: mayEdit('schedule'),
    props: mayEdit('props'), gear: mayEdit('equipment'), breakdown: mayEdit('breakdown'), mood: mayEdit('moodboard'),
    continuity: mayEdit('continuity'), camera: mayEdit('camera'), lighting: mayEdit('lighting'),
  }
  // Picking from the lists, per shot. Only for a saved shot, and only for the people the database lets (canPickFor mirrors it).
  const when = ctx.when
  const pick = {
    can: Object.fromEntries((['location', 'cast', 'mood', 'prop', 'gear', 'look'] as PickKind[]).map((k) => [k, Boolean(shot?.id) && !readOnly && canPickFor(b, k)])) as Record<PickKind, boolean>,
    picks: myPicks,
    set: (kind: PickKind, after: string[]) => setPicks(shot!.id, kind, myPicks?.[kind] ?? [], after),
    options: {
      location: (see.locations ? locations?.locs ?? [] : []).map((l) => ({ id: l.id, label: l.name })),
      cast: (see.people ? people?.rows ?? [] : []).filter((r) => r.kind === 'cast').map((r) => ({ id: r.id, label: [displayName(r) || r.name, r.character && `as ${r.character}`].filter(Boolean).join(' ') || 'Cast member' })),
      mood: (see.mood ? boards?.boards ?? [] : []).map((x) => ({ id: x.id, label: x.title })),
      prop: (see.props ? props?.props ?? [] : []).map((x) => ({ id: x.id, label: x.name })),
      gear: (see.gear ? gear?.items ?? [] : []).filter((g) => !when || g.schedule_id === when.block.id).map((x) => ({ id: x.id, label: x.name })),
      look: (see.makeup ? looks?.looks ?? [] : []).map((x) => ({ id: x.id, label: x.name })),
    } as Record<PickKind, { id: string; label: string }[]>,
  }
  return { ctx, generalCall, counts, visible, needsBoxes, lookBoxes, see, seeLighting, edit, pick, sceneId: scene.id, camera, diagrams, lightData: lighting }
}
type ShotCtx = ReturnType<typeof useShotContext>

const Empty = ({ children }: { children: ReactNode }) => <p className="lb-caption">{children}</p>
/** A part of the shot's context. Someone who may edit that department sees an Edit button that goes to the department's page; everyone else sees a plain Open link and the content stays read only. */
const Part = ({ title, to, link, edit, children }: { title: string; to?: string; link?: string; edit?: string; children: ReactNode }) => (
  <section className="lb-stack" style={{ gap: 8 }}>
    <div className="lb-spread"><span className="lb-label">{title}</span>{edit ? <Link className="lb-btn lb-btn--sm lb-btn--primary" to={edit}>Edit</Link> : to && <Link className="lb-btn lb-btn--sm" to={to}>{link ?? 'Open'}</Link>}</div>
    {children}
  </section>
)

/** Pick from the existing list for THIS shot (people the database lets only). Chips show what the shot has; the dropdown adds from the rest. Nothing is created here. */
function PickEditor({ s, kind, shown, noun }: { s: ShotCtx; kind: PickKind; shown: string[]; noun: string }) {
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  if (!s.pick.can[kind]) return null
  const all = s.pick.options[kind], label = (id: string) => all.find((o) => o.id === id)?.label ?? 'Item'
  const own = (s.pick.picks?.[kind]?.length ?? 0) > 0
  const run = async (after: string[]) => { setBusy(true); setErr(null); try { await s.pick.set(kind, after) } catch (e) { setErr(e instanceof Error ? e.message : 'Could not save. Try again.') } finally { setBusy(false) } }
  const rest = all.filter((o) => !shown.includes(o.id))
  return (
    <div className="lb-stack" style={{ gap: 6 }}>
      {shown.length > 0 && (
        <div className="lb-row" style={{ flexWrap: 'wrap', gap: 6 }}>
          {shown.map((id) => <button key={id} type="button" className="lb-btn lb-btn--sm" disabled={busy} onClick={() => void run(shown.filter((x) => x !== id))} aria-label={`Remove ${label(id)} from this shot`}>{label(id)} ×</button>)}
        </div>
      )}
      <div className="lb-row" style={{ flexWrap: 'wrap', gap: 6 }}>
        <select className="lb-input" style={{ maxWidth: 280 }} value="" disabled={busy || rest.length === 0} aria-label={`Add ${noun} to this shot`} onChange={(e) => { if (e.target.value) void run([...shown, e.target.value]) }}>
          <option value="">{rest.length ? `Add ${noun}…` : `No more ${noun} to add`}</option>
          {rest.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
        </select>
        {own && <button type="button" className="lb-btn lb-btn--sm lb-btn--quiet" disabled={busy} onClick={() => void run([])}>Use the scene's list</button>}
      </div>
      <span className="lb-caption">{own ? 'Chosen for this shot only.' : 'Showing the scene\'s list. Add or remove to choose for this shot only.'}</span>
      {err && <span className="lb-caption" role="alert" style={{ color: 'var(--lb-danger, #b3261e)' }}>{err}</span>}
    </div>
  )
}

export function PeopleTab({ s }: { s: ShotCtx }) {
  const paths = s.ctx.cast.map((r) => r.picture_path).filter((x): x is string => Boolean(x))
  const urls = usePeopleUrls(paths).data
  const [photo, setPhoto] = useState<{ src: string; name: string } | null>(null)
  const row = (r: CrewRow) => {
    const name = displayName(r) || r.character || r.role || 'Someone', src = r.picture_path ? urls?.get(r.picture_path) : undefined
    const role = r.kind === 'cast' ? (r.character ? `as ${r.character}` : r.role) : r.role
    return (
      <div key={r.id} className="lb-row" style={{ alignItems: 'center' }}>
        <PersonPhoto name={name} src={src} size={40} onOpen={src ? () => setPhoto({ src, name }) : undefined} />
        <span className="lb-stack" style={{ gap: 0 }}><span className="lb-body-strong">{r.name || <span className="lb-muted">{r.kind === 'cast' ? 'Not cast yet' : 'No name'}</span>}</span><span className="lb-caption">{[role, r.kind === 'crew' ? r.department : ''].filter(Boolean).join(' · ') || '–'}</span></span>
      </div>
    )
  }
  return (
    <div className="lb-stack">
      <Part title={`Cast ${s.ctx.cast.length}`} to="../cast" link="Open Cast and crew" edit={s.edit.people ? '../cast' : undefined}>{s.ctx.cast.length ? s.ctx.cast.map(row) : <Empty>No cast is linked to this scene yet. Link people to scenes on the Cast and crew page.</Empty>}<PickEditor s={s} kind="cast" shown={s.ctx.cast.map((r) => r.id)} noun="cast" /></Part>
      {photo && <PhotoOverlay src={photo.src} alt={photo.name} onClose={() => setPhoto(null)} />}
    </div>
  )
}

export function MakeupTab({ s }: { s: ShotCtx }) {
  const { pid } = useOutletContext<Ctx>()
  const looksData = useMakeupHair(pid, s.see.makeup).data
  const lookPaths = s.ctx.looks.flatMap((g) => g.looks.map((l) => looksData?.pictures.get(l.id)?.[0]?.path)).filter((x): x is string => Boolean(x))
  const lookUrls = useLookUrls(lookPaths).data
  const lookItem = (l: Look) => {
    const first = looksData?.pictures.get(l.id)?.[0], src = first ? lookUrls?.get(first.path) : undefined
    return (
      <li key={l.id}>
        {src ? <img className="lb-lookthumb" src={src} alt="" loading="lazy" /> : <span className="lb-lookthumb" aria-hidden="true" />}
        <span className="lb-stack" style={{ gap: 0, minWidth: 0, flex: 1 }}>
          <Link className="lb-body-strong" to={`../makeup-hair?look=${l.id}`}>{l.name}</Link>
          <span className="lb-caption">{[minutesText(l.minutes), l.description].filter(Boolean).join(' · ')}</span>
        </span>
      </li>
    )
  }
  const names = new Map(s.ctx.cast.map((r) => [r.id, displayName(r) || r.character || 'Actor']))
  const groups = s.ctx.looks
  return (
    <div className="lb-stack">
      {groups.length === 0 ? <Empty>No makeup or hair look is set for this scene yet.</Empty> : groups.map((g) => (
        <Part key={g.person?.id ?? 'any'} title={g.person ? `Makeup and hair for ${names.get(g.person.id) ?? (g.person.name || 'another actor')}` : `Makeup and hair for any actor ${g.looks.length}`} to="../makeup-hair" edit={s.edit.makeup ? `../makeup-hair?look=${g.looks[0]?.id ?? ''}` : undefined}><ul className="lb-looklist">{g.looks.map(lookItem)}</ul></Part>
      ))}
      <PickEditor s={s} kind="look" shown={[...new Set(groups.flatMap((g) => g.looks.map((l) => l.id)))]} noun="looks" />
    </div>
  )
}

export function WhereTab({ s }: { s: ShotCtx }) {
  const data = useLocations(useOutletContext<Ctx>().pid).data
  const covers = s.ctx.locations.map((l) => data?.photos.get(l.id)?.[0]?.path).filter((x): x is string => Boolean(x))
  const urls = useLocationUrls(covers).data
  const w = s.ctx.when
  return (
    <div className="lb-stack">
      <Part title="Shoot day" to="../schedule" edit={s.edit.schedule ? '../schedule' : undefined}>
        {w ? (
          <div className="lb-stack" style={{ gap: 2 }}>
            <span className="lb-body-strong">{w.block.name}, shoot day {w.dayNo} of {w.dayCount}</span>
            <span className="lb-caption">{formatDate(w.day.day_date, true)}{w.day.location ? ` · ${w.day.location}` : ''}{s.generalCall ? ` · general call ${s.generalCall}` : ''}</span>
          </div>
        ) : <Empty>Not scheduled yet. Place the scene on a shoot day in the Schedule.</Empty>}
      </Part>
      <Part title={`Locations ${s.ctx.locations.length}`} to="../locations" edit={s.edit.locations ? '../locations' : undefined}>
        {s.ctx.locations.length === 0 ? <Empty>No location is linked to this scene yet. Link one on the Locations page.</Empty> : s.ctx.locations.map((l, i) => {
          const cover = data?.photos.get(l.id)?.[0], src = cover ? urls?.get(cover.path) : undefined
          return (
            <div key={l.id} className="lb-row" style={{ alignItems: 'flex-start' }}>
              <span className="lb-loccover" style={{ width: 88, height: 60 }}>{src ? <img src={src} alt="" loading="lazy" /> : <span className="lb-caption">–</span>}</span>
              <span className="lb-stack" style={{ gap: 2, minWidth: 0, flex: 1 }}>
                <span className="lb-body-strong">{l.name} {i === 0 && s.ctx.locations.length > 1 && <Badge kind="plain">First choice</Badge>} {l.int_ext && <Badge kind="plain">{l.int_ext}</Badge>}</span>
                {l.address && <a className="lb-caption" href={openInMapsUrl(l)} target="_blank" rel="noreferrer">{l.address}</a>}
                {l.parking && <span className="lb-caption">Parking: {l.parking}</span>}
                {l.hospital && <span className="lb-caption">Nearest hospital: {l.hospital}</span>}
              </span>
            </div>
          )
        })}
        <PickEditor s={s} kind="location" shown={s.ctx.locations.map((l) => l.id)} noun="locations" />
      </Part>
    </div>
  )
}

export function NeedsTab({ s }: { s: ShotCtx }) {
  return (
    <div className="lb-stack">
      {s.see.props && (
        <Part title={`Props ${s.ctx.props.length}`} to="../props" edit={s.edit.props ? '../props' : undefined}>
          {s.ctx.props.length ? s.ctx.props.map((p) => <div key={p.id} className="lb-stack" style={{ gap: 0 }}><span className="lb-body-strong">{p.name}{p.quantity > 1 ? ` × ${p.quantity}` : ''}</span>{p.description && <span className="lb-caption">{p.description}</span>}</div>) : <Empty>No props are linked to this scene yet.</Empty>}
          <PickEditor s={s} kind=\"prop\" shown={s.ctx.props.map((p) => p.id)} noun=\"props\" />
        </Part>
      )}
      {s.see.gear && (
        <Part title={`Gear ${s.ctx.gear.length}`} to="../equipment" edit={s.edit.gear ? '../equipment' : undefined}>
          {s.ctx.gear.length ? s.ctx.gear.map((g) => <div key={g.id} className="lb-stack" style={{ gap: 0 }}><span className="lb-body-strong">{g.name}{g.quantity > 1 ? ` × ${g.quantity}` : ''}</span>{(g.category || g.description) && <span className="lb-caption">{[g.category, g.description].filter(Boolean).join(' · ')}</span>}</div>) : <Empty>No gear is linked to this scene yet.</Empty>}
          <PickEditor s={s} kind=\"gear\" shown={s.ctx.gear.map((g) => g.id)} noun=\"gear\" />
        </Part>
      )}
      {s.see.breakdown && (
        <Part title="From the breakdown" to={`../breakdown?scene=${s.ctx.breakdown?.scene_id ?? ''}`} link="Open the sheet" edit={s.edit.breakdown ? `../breakdown?scene=${s.ctx.breakdown?.scene_id ?? ''}` : undefined}>
          {s.needsBoxes.length ? s.needsBoxes.map((x) => <div key={x.key} className="lb-stack" style={{ gap: 0 }}><span className="lb-caption">{x.label}</span><span className="lb-bdtext">{(s.ctx.breakdown as unknown as Record<string, string>)[x.key]}</span></div>) : <Empty>Nothing is written in the breakdown for this scene yet.</Empty>}
        </Part>
      )}
    </div>
  )
}

export function LookTab({ s }: { s: ShotCtx }) {
  const paths = s.ctx.boards.flatMap((x) => x.images.map((i) => i.image_path))
  const urls = useMoodUrls(paths).data
  const [photo, setPhoto] = useState<{ src: string; name: string } | null>(null)
  return (
    <div className="lb-stack">
      {s.see.mood && (
        <Part title={`Mood boards ${s.ctx.boards.length}`} to="../moodboard" edit={s.edit.mood ? `../moodboard?scene=${s.sceneId}` : undefined}>
          {s.ctx.boards.length === 0 ? <Empty>No mood board is linked to this scene yet.</Empty> : s.ctx.boards.map(({ board, images }) => (
            <div key={board.id} className="lb-stack" style={{ gap: 6 }}>
              <span className="lb-body-strong">{board.title}</span>
              {board.notes && <span className="lb-bdtext">{board.notes}</span>}
              {images.length > 0 && (
                <div className="lb-mbpics">{images.map((i) => {
                  const src = urls?.get(i.image_path)
                  return src ? <button key={i.id} type="button" className="lb-mbpic-btn" onClick={() => setPhoto({ src, name: i.caption || board.title })} aria-label={`Open picture ${i.caption}`}><img src={src} alt={i.caption || board.title} loading="lazy" style={{ width: '100%', borderRadius: 16 }} /></button> : null
                })}</div>
              )}
            </div>
          ))}
          <PickEditor s={s} kind="mood" shown={s.ctx.boards.map((x) => x.board.id)} noun="mood boards" />
        </Part>
      )}
      {s.see.breakdown && s.lookBoxes.length > 0 && (
        <Part title="From the breakdown" to={`../breakdown?scene=${s.ctx.breakdown?.scene_id ?? ''}`} link="Open the sheet" edit={s.edit.breakdown ? `../breakdown?scene=${s.ctx.breakdown?.scene_id ?? ''}` : undefined}>
          {s.lookBoxes.map((x) => <div key={x.key} className="lb-stack" style={{ gap: 0 }}><span className="lb-caption">{x.label}</span><span className="lb-bdtext">{(s.ctx.breakdown as unknown as Record<string, string>)[x.key]}</span></div>)}
        </Part>
      )}
      {photo && <PhotoOverlay src={photo.src} alt={photo.name} onClose={() => setPhoto(null)} />}
    </div>
  )
}
/** Continuity pictures for the shot's scene, read only: every department's entries, with the pictures to match. */
export function ContinuityTab({ s }: { s: ShotCtx }) {
  const { b, pid } = useOutletContext<Ctx>()
  const data = useContinuity(pid, s.see.continuity).data
  const paths = s.ctx.continuity.flatMap((e) => (data?.images.get(e.id) ?? []).map((i) => i.path))
  const urls = useContUrls(paths).data
  const [photo, setPhoto] = useState<{ src: string; name: string } | null>(null)
  return (
    <div className="lb-stack">
      <Part title={`Continuity ${s.ctx.continuity.length}`} to="../continuity" edit={s.edit.continuity ? `../continuity?scene=${s.sceneId}` : undefined}>
        {s.ctx.continuity.length === 0 ? <Empty>No continuity pictures are linked to this scene yet.</Empty> : s.ctx.continuity.map((e) => {
          const imgs = data?.images.get(e.id) ?? []
          const name = e.title || `${teamName(b.teams, e.team_id)} continuity`
          return (
            <div key={e.id} className="lb-stack" style={{ gap: 6 }}>
              <span className="lb-body-strong">{name} <Badge kind="plain">{teamName(b.teams, e.team_id)}</Badge></span>
              {e.notes && <span className="lb-bdtext">{e.notes}</span>}
              {imgs.length > 0 && (
                <div className="lb-mbpics">{imgs.map((i) => {
                  const src = urls?.get(i.path)
                  return src ? <button key={i.id} type="button" className="lb-mbpic-btn" onClick={() => setPhoto({ src, name: i.caption || name })} aria-label={`Open picture ${i.caption}`}><img src={src} alt={i.caption || name} loading="lazy" /></button> : null
                })}</div>
              )}
            </div>
          )
        })}
      </Part>
      {photo && <PhotoOverlay src={photo.src} alt={photo.name} onClose={() => setPhoto(null)} />}
    </div>
  )
}
/** The camera report's takes for the shot's scene, read only, one table per roll. Only the camera report is shown here (not the camera test or the gear checklist). */
export function CameraTab({ s }: { s: ShotCtx }) {
  const cell = { padding: '8px', whiteSpace: 'nowrap' as const, fontSize: 14 }
  return (
    <div className="lb-stack">
      <Part title={`Camera report ${s.counts.camera}`} to="../camera/report" edit={s.edit.camera ? '../camera/report' : undefined}>
        {s.camera.length === 0 ? <Empty>Nothing is in the camera report for this scene yet.</Empty> : s.camera.map(({ report: r, takes }) => (
          <div key={r.id} className="lb-stack" style={{ gap: 6 }}>
            <span className="lb-body-strong">{[r.roll && `Roll ${r.roll}`, r.camera && `Camera ${r.camera}`, r.body, r.frame_rate && `${r.frame_rate} fps`, r.shutter && `Shutter ${r.shutter}`, r.iso && `ISO ${r.iso}`, r.white_balance && `${r.white_balance} K`].filter(Boolean).join(' · ') || 'Camera report'}</span>
            <div className="lb-scroll-x lb-rows">
              <table aria-label={`Takes of roll ${r.roll}`}>
                <thead><tr>{['Slate', 'Take', 'Lens', 'T-stop', 'Filter', 'ND', 'Focus', 'OK / NG', 'Notes'].map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead>
                <tbody>{takes.map((t) => (
                  <tr key={t.id}>
                    <td style={cell}>{t.slate}</td><td style={cell}>{t.take}</td><td style={cell}>{t.lens}</td><td style={cell}>{t.t_stop}</td><td style={cell}>{t.filter}</td><td style={cell}>{t.nd}</td><td style={cell}>{t.focus_distance}</td>
                    <td style={cell}>{[t.circled && 'OK', t.no_good && 'NG'].filter(Boolean).join(' ')}</td><td style={{ ...cell, whiteSpace: 'normal' }}>{t.notes}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          </div>
        ))}
      </Part>
    </div>
  )
}

/** The lighting diagrams of the shot's scene with their fixture key. Editors get an Edit button that opens the diagram full page and comes back here. */
export function LightingTab({ s, onEditing }: { s: ShotCtx; onEditing?: (open: boolean) => void }) {
  return <div className="lb-stack"><ShotLighting s={s} fixtures onEditing={onEditing} /></div>
}
void Icon
