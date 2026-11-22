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
import { minutesText, useLookUrls, useMakeupHair } from '../lib/makeupHair'
import { levelFor } from '../lib/project'
import { useProps } from '../lib/props'
import { LOOK_BOXES, NEEDS_BOXES, filledBoxes, sceneContext, type SceneContext } from '../lib/sceneContext'
import { formatDate, useScheduleData } from '../lib/schedule'
import type { Scene } from '../lib/types'
import type { Look } from '../lib/makeupHair'

export type ContextTab = 'people' | 'where' | 'needs' | 'look'

/** What the four context tabs need, read live from the tables the other pages own. Nothing is stored on the shot. */
export function useShotContext(scene: Scene, shot: { id: string; scene_id: string; position: number } | null) {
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
  const see = {
    makeup: seeMakeup,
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
    looks: see.makeup ? looks : undefined,
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [scene.id, shot?.id, people, locations, props, gear, boards, schedule, breakdown, looks, see.makeup, see.people, see.locations, see.props, see.gear, see.mood, see.schedule, see.breakdown])
  const generalCall = useMemo(() => {
    if (!ctx.when || !sheets) return ''
    const sheet = sheets.sheets.get(ctx.when.day.id)
    const revs = sheet ? sheets.revisions.get(sheet.id) ?? [] : []
    return revs[revs.length - 1]?.snapshot.general_call ?? ''
  }, [ctx.when, sheets])
  const needsBoxes = filledBoxes(ctx.breakdown, NEEDS_BOXES), lookBoxes = filledBoxes(ctx.breakdown, LOOK_BOXES)
  const counts: Record<ContextTab, number> = {
    people: ctx.cast.length,
    where: ctx.locations.length + (ctx.when ? 1 : 0),
    needs: ctx.props.length + ctx.gear.length + needsBoxes.length,
    look: ctx.boards.length + lookBoxes.length,
  }
  const visible: Record<ContextTab, boolean> = {
    people: see.people, where: see.locations || see.schedule, needs: see.props || see.gear || see.breakdown, look: see.mood || see.breakdown,
  }
  return { ctx, generalCall, counts, visible, needsBoxes, lookBoxes, see }
}
type ShotCtx = ReturnType<typeof useShotContext>

const Empty = ({ children }: { children: ReactNode }) => <p className="lb-caption">{children}</p>
const Part = ({ title, to, link, children }: { title: string; to?: string; link?: string; children: ReactNode }) => (
  <section className="lb-stack" style={{ gap: 8 }}>
    <div className="lb-spread"><span className="lb-label">{title}</span>{to && <Link className="lb-btn lb-btn--sm" to={to}>{link ?? 'Open'}</Link>}</div>
    {children}
  </section>
)

export function PeopleTab({ s }: { s: ShotCtx }) {
  const { pid } = useOutletContext<Ctx>()
  const paths = s.ctx.cast.map((r) => r.picture_path).filter((x): x is string => Boolean(x))
  const urls = usePeopleUrls(paths).data
  const [photo, setPhoto] = useState<{ src: string; name: string } | null>(null)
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
  const looksOf = (id: string) => s.ctx.looks.find((g) => g.person?.id === id)?.looks ?? []
  const anyActor = s.ctx.looks.find((g) => g.person === null)?.looks ?? []
  const castIds = new Set(s.ctx.cast.map((r) => r.id))
  const others = s.ctx.looks.filter((g) => g.person && !castIds.has(g.person.id))   // named on a look for this scene, not on its cast list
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
      <Part title={`Cast ${s.ctx.cast.length}`} to="../cast" link="Open Cast and crew">{s.ctx.cast.length ? s.ctx.cast.map((r) => {
        const mine = looksOf(r.id)
        return (
          <div key={r.id} className="lb-stack" style={{ gap: 2 }}>
            {row(r)}
            {s.see.makeup && (
              <div style={{ marginLeft: 50 }}>
                <span className="lb-caption">Makeup and hair</span>
                {mine.length > 0 ? <ul className="lb-looklist">{mine.map(lookItem)}</ul> : anyActor.length > 0 ? <p className="lb-caption" style={{ margin: 0 }}>No look chosen for this actor. See the looks for any actor below.</p> : <p className="lb-caption" style={{ margin: 0 }}>No look set for this scene.</p>}
              </div>
            )}
          </div>
        )
      }) : <Empty>No cast is linked to this scene yet. Link people to scenes on the Cast and crew page.</Empty>}</Part>
      {s.see.makeup && others.map((g) => <Part key={g.person!.id} title={`Makeup and hair for ${g.person!.name || 'another actor'}`} to="../makeup-hair"><ul className="lb-looklist">{g.looks.map(lookItem)}</ul></Part>)}
      {s.see.makeup && anyActor.length > 0 && <Part title={`Makeup and hair for any actor ${anyActor.length}`} to="../makeup-hair"><ul className="lb-looklist">{anyActor.map(lookItem)}</ul></Part>}
      {photo && <PhotoOverlay src={photo.src} alt={photo.name} onClose={() => setPhoto(null)} />}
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
      <Part title="Shoot day" to="../schedule">
        {w ? (
          <div className="lb-stack" style={{ gap: 2 }}>
            <span className="lb-body-strong">{w.block.name}, shoot day {w.dayNo} of {w.dayCount}</span>
            <span className="lb-caption">{formatDate(w.day.day_date, true)}{w.day.location ? ` · ${w.day.location}` : ''}{s.generalCall ? ` · general call ${s.generalCall}` : ''}</span>
          </div>
        ) : <Empty>Not scheduled yet. Place the scene on a shoot day in the Schedule.</Empty>}
      </Part>
      <Part title={`Locations ${s.ctx.locations.length}`} to="../locations">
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
      </Part>
    </div>
  )
}

export function NeedsTab({ s }: { s: ShotCtx }) {
  return (
    <div className="lb-stack">
      {s.see.props && (
        <Part title={`Props ${s.ctx.props.length}`} to="../props">
          {s.ctx.props.length ? s.ctx.props.map((p) => <div key={p.id} className="lb-stack" style={{ gap: 0 }}><span className="lb-body-strong">{p.name}{p.quantity > 1 ? ` × ${p.quantity}` : ''}</span>{p.description && <span className="lb-caption">{p.description}</span>}</div>) : <Empty>No props are linked to this scene yet.</Empty>}
        </Part>
      )}
      {s.see.gear && (
        <Part title={`Gear ${s.ctx.gear.length}`} to="../equipment">
          {s.ctx.gear.length ? s.ctx.gear.map((g) => <div key={g.id} className="lb-stack" style={{ gap: 0 }}><span className="lb-body-strong">{g.name}{g.quantity > 1 ? ` × ${g.quantity}` : ''}</span>{(g.category || g.description) && <span className="lb-caption">{[g.category, g.description].filter(Boolean).join(' · ')}</span>}</div>) : <Empty>No gear is linked to this scene yet.</Empty>}
        </Part>
      )}
      {s.see.breakdown && (
        <Part title="From the breakdown" to={`../breakdown?scene=${s.ctx.breakdown?.scene_id ?? ''}`} link="Open the sheet">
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
        <Part title={`Mood boards ${s.ctx.boards.length}`} to="../moodboard">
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
        </Part>
      )}
      {s.see.breakdown && s.lookBoxes.length > 0 && (
        <Part title="From the breakdown" to={`../breakdown?scene=${s.ctx.breakdown?.scene_id ?? ''}`} link="Open the sheet">
          {s.lookBoxes.map((x) => <div key={x.key} className="lb-stack" style={{ gap: 0 }}><span className="lb-caption">{x.label}</span><span className="lb-bdtext">{(s.ctx.breakdown as unknown as Record<string, string>)[x.key]}</span></div>)}
        </Part>
      )}
      {photo && <PhotoOverlay src={photo.src} alt={photo.name} onClose={() => setPhoto(null)} />}
    </div>
  )
}
void Icon
