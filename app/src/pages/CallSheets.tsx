import { Fragment, useEffect, useMemo, useState } from 'react'
import { Link, useOutletContext, useSearchParams } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { navState, type Ctx } from '../components/ProjectLayout'
import { PageHeader } from '../components/PageHeader'
import { canDownload } from '../lib/downloads'
import { Badge, Banner, Dialog, EmptyState, Icon, SceneChip, SwipeRow } from '../components/ui'
import { ShotWindow } from '../components/ShotWindow'
import { DayShotDialog, type DayShotMode } from '../components/DayShotDialog'
import { dayShotLabels, useDayShots, type DayShot } from '../lib/dayShots'
import { buildProgressInput, fetchProgress, refreshProgressFile, useProgressReports } from '../lib/progress'
import { castNamesForScene, useCastCrew } from '../lib/castcrew'
import { looksOfPersonInScenes, minutesText, useMakeupHair } from '../lib/makeupHair'
import { callSheetPdf } from '../lib/callsheetPdf'
import { CallSheetSend, LockToggle } from '../components/CallSheetSend'
import { googleMapsUrl, platformMapsUrl, useLocations } from '../lib/locations'
import { MET_CREDIT, fetchWeather, useDayWeather, withinForecast } from '../lib/weather'
import {
  buildLocations, buildSnapshot, canEditSheets, cleanTimes, checkDayTimes, locationLine, shootWindow, timeWarning, useCallSheets, type CallTimes, type SheetRevision, type SheetSnapshot,
} from '../lib/callsheets'
import { friendlyError } from '../lib/errors'
import { estimateLines } from '../lib/fountain'
import { levelFor, useScenes } from '../lib/project'
import { dayEntries, eighthsLabel, eighthsOf, formatDate, formatRange, shotDayId, useScheduleData, type ShootDay } from '../lib/schedule'
import { useSceneTexts } from '../lib/script'
import { SECTIONS } from '../lib/sections'
import { STATUS_TEXT, canChangeStatus, shotLabel, sizeName, timeText, useShots, type ShotStatus } from '../lib/shots'
import { supabase } from '../lib/supabase'

const errText = (e: unknown) => (e instanceof Error && !('code' in e) ? e.message : friendlyError(e))
const KEY = 'lineboard.callsheets.schedule.'
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '')

/** The OK take of a shot, filled in on the call sheet by the people who change status. Saves when you leave the box. */
function OkTake({ shot, onSaved, onError, table = 'shots' }: { shot: { id: string; description: string; ok_take: string }; onSaved: () => void; onError: (m: string) => void; table?: 'shots' | 'day_shots' }) {
  const [v, setV] = useState(shot.ok_take)
  useEffect(() => { setV(shot.ok_take) }, [shot.ok_take])
  async function save() {
    const next = v.trim()
    if (next === shot.ok_take) return
    const { error } = await supabase.from(table).update({ ok_take: next }).eq('id', shot.id)
    if (error) onError(errText(error)); else onSaved()
  }
  return (
    <label className="lb-oktake"><span className="lb-sr">OK take of shot {shot.description || ''}</span>
      <input className="lb-input lb-fill" value={v} maxLength={60} placeholder="OK take" aria-label={`OK take of shot ${shot.description || ''}`.trim()} onChange={(e) => setV(e.target.value)} onBlur={() => void save()} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} />
    </label>
  )
}

/** The one state of a call sheet: Not started, Editing (unlocked), Locked (ready to publish) or Published. */
function SheetState({ sheet }: { sheet: { locked: boolean; rev_no: number } | undefined }) {
  if (!sheet) return <Badge kind="omitted">Not started</Badge>
  if (sheet.rev_no > 0) return <Badge kind="locked">Published</Badge>
  return sheet.locked ? <Badge kind="plain">Locked, ready to publish</Badge> : <Badge kind="stale">Editing</Badge>
}

export default function CallSheetsPage() {
  const { b, pid } = useOutletContext<Ctx>()
  const qc = useQueryClient()
  const def = SECTIONS.find((s) => s.path === 'callsheets')!
  const st = navState(b, def)
  const editor = canEditSheets(b)
  const [sp, setSp] = useSearchParams()
  const dayId = sp.get('day')
  const sched = useScheduleData(pid)
  const sheetsQ = useCallSheets(pid, editor)
  const scenesQ = useScenes(pid)
  const crewQ = useCastCrew(pid, false)
  const looksQ = useMakeupHair(pid, levelFor(b, 'makeup_hair') !== 'none')   // empty for teams that cannot read Makeup and hair
  const shotsQ = useShots(pid, true)
  const dayShotsQ = useDayShots(pid)
  const [dsDialog, setDsDialog] = useState<DayShotMode | null>(null)
  const statusEd = canChangeStatus(b)
  const progQ = useProgressReports(pid, true)
  const [wrapOpen, setWrapOpen] = useState<null | 'wrap' | 'reopen'>(null)
  const [wrapTime, setWrapTime] = useState('')
  const [wrapNotes, setWrapNotes] = useState('')
  async function setShotStatus(id: string, status: ShotStatus, table: 'shots' | 'day_shots' = 'shots') {
    setError(null)
    const { error: e } = await supabase.from(table).update({ status }).eq('id', id)
    if (e) setError(errText(e))
    void qc.invalidateQueries({ queryKey: [table === 'shots' ? 'shots' : 'day-shots', pid] })
  }
  const active = useMemo(() => (scenesQ.data ?? []).filter((s) => s.status === 'active'), [scenesQ.data])
  const texts = useSceneTexts(pid, useMemo(() => active.map((s) => s.id), [active]))
  const schedules = useMemo(() => sched.data?.schedules ?? [], [sched.data])
  const [chosen, setChosen] = useState<string>(() => { try { return localStorage.getItem(KEY + pid) ?? '' } catch { return '' } })
  const dayRow = (sched.data?.days ?? []).find((d) => d.id === dayId)
  /** The block to show when none was chosen: the one running today, else the next one coming up, else the latest. */
  const defaultBlock = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10)
    const dated = schedules.filter((x) => x.start_date && x.end_date)
    return dated.find((x) => x.start_date! <= today && today <= x.end_date!) ?? dated.find((x) => x.start_date! > today) ?? dated[dated.length - 1] ?? schedules[0]
  }, [schedules])
  const current = schedules.find((s) => s.id === (dayRow?.schedule_id ?? chosen)) ?? defaultBlock
  const days = useMemo(() => (sched.data?.days ?? []).filter((d) => d.schedule_id === current?.id), [sched.data, current?.id])
  const day = days.find((d) => d.id === dayId)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [shotOpen, setShotOpen] = useState<string | null>(null)
  const [edit, setEdit] = useState<{ general_call: string; shoot_start: string; shoot_end: string; hospital: string; notes: string; base_location_id: string; call_times: CallTimes } | null>(null)
  useEffect(() => { setEdit(null); setError(null) }, [dayId])
  const refresh = () => { void qc.invalidateQueries({ queryKey: ['callsheets', pid] }); void qc.invalidateQueries({ queryKey: ['schedule', pid] }) }
  function choose(id: string) { setChosen(id); try { localStorage.setItem(KEY + pid, id) } catch { /* private window */ } }

  const sheet = day ? sheetsQ.data?.sheets.get(day.id) : undefined
  const revs: SheetRevision[] = sheet ? sheetsQ.data?.revisions.get(sheet.id) ?? [] : []
  const latest = revs[revs.length - 1]
  const draft = sheet ? sheetsQ.data?.drafts.get(sheet.id) : undefined

  const entriesOfDay = (d: string) => dayEntries(d, sched.data?.placements ?? [], sched.data?.shotPlacements ?? [], shotsQ.data ?? [])
  const sceneIdsOfDay = (d: string) => entriesOfDay(d).map((e) => e.scene_id)
  const sceneInfo = (s: { id: string; heading: string }) => {
    const els = texts.data?.get(s.id)?.elements
    return {
      pages: els ? eighthsLabel(eighthsOf(estimateLines(s.heading, els))) : '',
      cast: castNamesForScene(crewQ.data?.rows ?? [], crewQ.data?.scenes ?? new Map(), s.id),
    }
  }
  const lab = (s: { id: string; display_number: string | null }) => s.display_number ?? String(active.findIndex((x) => x.id === s.id) + 1)
  // the locations of the day: every first-choice location of its scenes, plus the day's own, each with its forecast
  const locQ = useLocations(pid)
  const dayScenes = useMemo(() => {
    if (!day) return []
    return dayEntries(day.id, sched.data?.placements ?? [], sched.data?.shotPlacements ?? [], shotsQ.data ?? []).map((e) => active.find((s) => s.id === e.scene_id)).filter((s): s is NonNullable<typeof s> => Boolean(s))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [day, sched.data, shotsQ.data, active])
  const locBase = useMemo(() => buildLocations(dayScenes, { locs: locQ.data?.locs ?? [], firstOf: locQ.data?.firstOf ?? new Map(), dayLocationId: draft?.base_location_id ?? day?.location_id ?? null }), [dayScenes, locQ.data, day?.location_id, draft?.base_location_id])
  const weather = useDayWeather(locBase.locations.map((l) => { const x = locQ.data?.locs.find((y) => y.id === l.id); return { id: l.id, lat: x?.lat ?? null, lng: x?.lng ?? null } }), day?.day_date)
  /** The copy of one shoot day's call sheet from everything it is built from. `weatherOf` gives a location's forecast line. */
  const buildFor = (d: ShootDay, weatherOf: (id: string) => string, everyone = false): SheetSnapshot | null => {
    if (!current) return null
    const dsheet = sheetsQ.data?.sheets.get(d.id), dd = dsheet ? sheetsQ.data?.drafts.get(dsheet.id) : undefined
    const entries = dayEntries(d.id, sched.data?.placements ?? [], sched.data?.shotPlacements ?? [], shotsQ.data ?? [])
    const scenes = entries.map((e) => active.find((x) => x.id === e.scene_id)).filter((x): x is NonNullable<typeof x> => Boolean(x))
    const blocks = buildLocations(scenes, { locs: locQ.data?.locs ?? [], firstOf: locQ.data?.firstOf ?? new Map(), dayLocationId: dd?.base_location_id ?? d.location_id ?? null, weatherOf: (l) => weatherOf(l.id) })
    const partialOf = (x: { id: string }) => { const e = entries.find((y) => y.scene_id === x.id); const all = (shotsQ.data ?? []).filter((y) => y.scene_id === x.id).length; return e && all > 0 && e.shot_ids.length < all ? `${e.shot_ids.length} of ${all} shots` : '' }
    const rows = crewQ.data?.rows ?? []
    return buildSnapshot({
      project: b.project.name, schedule: current.name, days, day: d, draft: { general_call: dd?.general_call ?? '', shoot_start: dd?.shoot_start ?? '', shoot_end: dd?.shoot_end ?? '', hospital: dd?.hospital ?? '', notes: dd?.notes ?? '', not_called: everyone ? [] : dd?.not_called ?? [], call_times: dd?.call_times ?? {} },
      scenes, sceneInfo, partialOf, castRows: rows.filter((r) => r.kind === 'cast'), crewRows: rows.filter((r) => r.kind === 'crew'), sceneLabel: lab,
      locations: blocks.locations, locationOfScene: blocks.locationOfScene,
      looksOf: (personId, sceneIds) => (looksQ.data ? looksOfPersonInScenes(looksQ.data, personId, sceneIds).map((l) => l.name).join(', ') : ''),
    })
  }
  /** Everyone the breakdown and the lists call for, including those taken off this call sheet (to show them with Add back). */
  const everyone: SheetSnapshot | null = useMemo(() => (day && editor ? buildFor(day, () => '', true) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [day, current, days, draft, active, sched.data, shotsQ.data, crewQ.data, looksQ.data, dayScenes, locQ.data, sheetsQ.data, editor])
  const live: SheetSnapshot | null = useMemo(() => (day ? buildFor(day, (id) => weather.get(id) ?? '') : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [day, current, days, draft, active, sched.data, shotsQ.data, crewQ.data, looksQ.data, texts.data, b.project.name, dayScenes, locQ.data, weather, sheetsQ.data])

  /** Publish every locked sheet of the block that is not published yet, each with its own forecast. */
  async function publishAll() {
    const todo = days.filter((d) => { const sh = sheetsQ.data?.sheets.get(d.id); return sh && sh.locked && sh.rev_no === 0 })
    for (const d of todo) {
      const sh = sheetsQ.data!.sheets.get(d.id)!
      const scenes = dayEntries(d.id, sched.data?.placements ?? [], sched.data?.shotPlacements ?? [], shotsQ.data ?? []).map((e) => active.find((x) => x.id === e.scene_id)).filter((x): x is NonNullable<typeof x> => Boolean(x))
      const base = buildLocations(scenes, { locs: locQ.data?.locs ?? [], firstOf: locQ.data?.firstOf ?? new Map(), dayLocationId: sheetsQ.data!.drafts.get(sh.id)?.base_location_id ?? d.location_id ?? null })
      const wm = new Map<string, string>()
      await Promise.all(base.locations.map(async (l) => {
        const x = locQ.data?.locs.find((y) => y.id === l.id)
        if (x?.lat != null && x?.lng != null && withinForecast(d.day_date)) { try { wm.set(l.id, (await fetchWeather(x.lat, x.lng, d.day_date)).summary) } catch { /* no forecast line */ } }
      }))
      const snap = buildFor(d, (id) => wm.get(id) ?? '')
      const { error: e } = await supabase.rpc('publish_call_sheet', { sid: sh.id, snap, note_in: '' })
      if (e) throw e
    }
    refresh()
  }

  /** The look an actor has on this day and the make-up time it needs, shown beside the make-up time field. */
  const needHint = (personId: string) => {
    const d = looksQ.data
    if (!d) return ''
    const ls = looksOfPersonInScenes(d, personId, dayScenes.map((s) => s.id))
    const mins = ls.reduce((n, l) => n + (l.minutes ?? 0), 0)
    return ls.length ? `Look: ${ls.map((l) => l.name).join(', ')}${mins ? `. Needs ${minutesText(mins)}.` : ''}` : ''
  }
  const head = <PageHeader title="Call sheets" />
  if (st.locked) {
    return (<>{head}<EmptyState title="Call sheets are not open to your team" action={levelFor(b, 'call_sheets') === 'edit' ? undefined : <Link className="lb-btn" to="../team">Open Team and access</Link>}>The admin can change this in Team and access.</EmptyState></>)
  }
  const nameOf = (uid: string | null) => b.people.find((p) => p.account_id === uid)?.name ?? ''

  async function addSheet(dayId: string) {
    setBusy(true); setError(null)
    try {
      const { data, error: e } = await supabase.from('call_sheets').insert({ project_id: pid, day_id: dayId }).select('id').single()
      if (e) throw e
      const { error: e2 } = await supabase.from('call_sheet_drafts').insert({ sheet_id: data.id, project_id: pid })
      if (e2) throw e2
      refresh()
    } catch (e) { setError(errText(e)) } finally { setBusy(false) }
  }

  // ---- the list of shoot days
  if (!day) {
    const published = (id: string) => sheetsQ.data?.sheets.get(id)
    const blockLocked = Boolean(current?.locked)
    // editors see every day of a locked block (a day without a call sheet offers Add), and the sheets that exist in an unlocked one; everyone else only what is published
    const visible = days.filter((d) => (editor ? blockLocked || Boolean(published(d.id)) : (published(d.id)?.rev_no ?? 0) > 0))
    return (
      <>
        <PageHeader title="Call sheets"
          info={current ? <span>{current.name}, {formatRange(current.start_date, current.end_date)}</span> : undefined}
          quick={schedules.length > 1 ? (
            <select className="lb-input" style={{ width: 'auto' }} aria-label="Block" value={current?.id ?? ''} onChange={(e) => choose(e.target.value)}>{schedules.map((sc) => <option key={sc.id} value={sc.id}>{sc.name}</option>)}</select>
          ) : undefined} />
        {error && <p className="lb-error" role="alert">{error}</p>}
        {!b.project.script_locked && editor && <Banner lead="The script is not locked.">Scene numbers can still change. Lock the script before you publish, so the sheet and the scenes agree.</Banner>}
        {editor && current && sheetsQ.data && (
          <CallSheetSend pid={pid} block={{ id: current.id, name: current.name }} days={days} sheets={sheetsQ.data.sheets} nameOf={nameOf} refresh={refresh} publishAll={publishAll} />
        )}
        {sched.isLoading || sheetsQ.isLoading ? <p className="lb-caption" role="status">Loading</p> : !current ? (
          <EmptyState title="No block yet" action={<Link className="lb-btn lb-btn--primary" to="../schedule">Open the Schedule</Link>}>A call sheet is made for each shoot day when its block is locked. Create a block in the Schedule and add shoot days first.</EmptyState>
        ) : visible.length === 0 ? (
          <EmptyState title={editor ? (blockLocked ? 'No shoot days in this block' : 'This block is not locked yet') : 'No call sheets have been published yet'}
            action={editor && !blockLocked ? <Link className="lb-btn lb-btn--primary" to="../schedule">Open the Schedule</Link> : undefined}>
            {editor ? (blockLocked ? 'Add shoot days in the Schedule.' : 'Lock the block in the Schedule and its call sheets are created, one for each shoot day.') : 'When Direction publishes a call sheet it appears here.'}
          </EmptyState>
        ) : (
          <div className="lb-stack">
            {visible.map((d) => {
              const i = days.indexOf(d); const s = published(d.id)
              const n = sceneIdsOfDay(d.id).length
              const row = (
                <div className="lb-card lb-csday">
                  {s ? (
                    <button type="button" className="lb-csopen" onClick={() => setSp({ day: d.id })}>
                      <span className="lb-stack" style={{ gap: 2, alignItems: 'flex-start', textAlign: 'left' }}>
                        <strong>Day {i + 1}  {formatDate(d.day_date, true)}</strong>
                        <span className="lb-caption">{d.location || 'No location'}, {n} {n === 1 ? 'scene' : 'scenes'}</span>
                      </span>
                      <span className="lb-row">
                        <SheetState sheet={s} />
                        {s.rev_no > 0 && <span className="lb-caption">published {when(s.published_at)}</span>}
                      </span>
                    </button>
                  ) : (
                    <>
                      <span className="lb-stack lb-csopen" style={{ gap: 2, alignItems: 'flex-start', textAlign: 'left' }}>
                        <strong>Day {i + 1}  {formatDate(d.day_date, true)}</strong>
                        <span className="lb-caption">{d.location || 'No location'}, {n} {n === 1 ? 'scene' : 'scenes'}. No call sheet for this day.</span>
                      </span>
                      <button type="button" className="lb-btn lb-btn--sm" disabled={busy} onClick={() => void addSheet(d.id)}><Icon name="plus" /> Add call sheet</button>
                    </>
                  )}
                  {editor && s && <LockToggle sheetId={s.id} locked={s.locked} published={s.rev_no > 0} refresh={refresh} onError={setError} warning={warningFor(d.id, s.id)} />}
                </div>
              )
              return editor && s && s.rev_no === 0 ? (
                <SwipeRow key={d.id} label={`call sheet of day ${i + 1}`} confirmText="The call sheet and what you added to it are removed. You can add a new one for this day."
                  onDelete={async () => { const { data, error: e } = await supabase.from('call_sheets').delete().eq('id', s.id).select('id'); if (e) throw new Error(errText(e)); if (!data?.length) throw new Error('You do not have permission to do that.'); refresh() }}>
                  {row}
                </SwipeRow>
              ) : <div key={d.id}>{row}</div>
            })}
          </div>
        )}
      </>
    )
  }

  // ---- one call sheet
  const published = Boolean(sheet && sheet.rev_no > 0 && latest)
  const showing: SheetSnapshot | null = published ? latest!.snapshot : editor ? live : null
  const dayShots = (shotsQ.data ?? []).filter((x) => shotDayId(x, sched.data?.placements ?? [], sched.data?.shotPlacements ?? []) === day.id)
  const todayDS = (dayShotsQ.data ?? []).filter((d) => d.day_id === day.id)
  const counts = { planned: 0, done: 0, dropped: 0, skipped: 0 }
  for (const x of dayShots) counts[x.status]++
  for (const x of todayDS) counts[x.status]++
  const dayNo = days.indexOf(day) + 1
  const wrapped = progQ.data?.reports.find((r) => r.day_id === day.id)
  const placements = sched.data?.placements ?? [], shotPl = sched.data?.shotPlacements ?? []
  const labelOfShot = (x: { id: string; scene_id: string }) => {
    const sc = active.find((a) => a.id === x.scene_id); if (!sc) return ''
    return shotLabel(sc, active.indexOf(sc), (shotsQ.data ?? []).filter((z) => z.scene_id === sc.id).findIndex((z) => z.id === x.id) + 1)
  }
  /** Total time to shoot today: every shot of the day plus its pickups and extra shots; a shot with no estimate counts as nothing. */
  const totalMinutes = [...dayShots, ...todayDS].reduce((n, x) => n + (x.minutes ?? 0), 0)
  /** Minutes the shots of any day need (its shots plus pickups and extra shots). */
  const neededOn = (dayId: string) => [...(shotsQ.data ?? []).filter((x) => shotDayId(x, sched.data?.placements ?? [], sched.data?.shotPlacements ?? []) === dayId), ...(dayShotsQ.data ?? []).filter((x) => x.day_id === dayId)].reduce((n, x) => n + (x.minutes ?? 0), 0)
  const warningFor = (dayId: string, sheetId: string) => { const dr = sheetsQ.data?.drafts.get(sheetId); return timeWarning(neededOn(dayId), dr?.shoot_start, dr?.shoot_end) }
  const canTrim = editor && Boolean(sheet) && !sheet?.locked
  const dsLabels = dayShotLabels(dayShotsQ.data ?? [], shotsQ.data ?? [], scenesQ.data ?? [])
  /** Pickups and extra shots whose own shot is not in today's list (extra shots, and pickups added on another day for a shot not listed here). */
  const dsLoose = todayDS.filter((d) => !d.parent_shot_id || !dayShots.some((x) => x.id === d.parent_shot_id))
  const nextDsPosition = Math.max(0, ...todayDS.map((d) => d.position)) + 10
  const canAddDs = statusEd && !wrapped
  /** Pickups and extra shots skipped on an earlier day of this block. */
  const skippedDsBefore = (dayShotsQ.data ?? []).filter((d) => d.status === 'skipped').map((d) => ({ d, day: days.find((x) => x.id === d.day_id) }))
    .filter((r): r is { d: DayShot; day: NonNullable<typeof r.day> } => Boolean(r.day) && r.day!.day_date < day.day_date)
  /** Shots of this block skipped on an earlier day (not shot, still to be done). */
  const skippedBefore = (shotsQ.data ?? []).filter((x) => x.status === 'skipped').map((x) => ({ x, d: days.find((d) => d.id === shotDayId(x, placements, shotPl)) }))
    .filter((r): r is { x: typeof r.x; d: NonNullable<typeof r.d> } => Boolean(r.d) && r.d!.day_date < day.day_date)
    .sort((a, z) => a.d.day_date.localeCompare(z.d.day_date))
  /** Earlier days of this block that had shots and were never wrapped. */
  const unwrappedBefore = days.filter((d) => d.day_date < day.day_date && !progQ.data?.reports.some((r) => r.day_id === d.id) && ((shotsQ.data ?? []).some((x) => shotDayId(x, placements, shotPl) === d.id) || (dayShotsQ.data ?? []).some((x) => x.day_id === d.id)))
  const addPickupButton = (x: { id: string }) => {
    const shot = (shotsQ.data ?? []).find((z) => z.id === x.id)
    return canAddDs && shot ? <button type="button" className="lb-btn lb-btn--sm" onClick={() => setDsDialog({ kind: 'pickup', parent: shot })}>Add pickup</button> : null
  }
  /** One pickup or extra shot: the same line as a shot, editable until the day is wrapped. */
  const dsRow = (d: DayShot, nested = true) => (
    <div key={d.id} className={'lb-csshot' + (nested ? ' lb-csshot--nested' : '') + (d.status === 'dropped' ? ' is-dropped' : '')}>
      <button type="button" className="lb-stag lb-csshot-open" aria-label="Open shot" onClick={() => setDsDialog({ kind: 'edit', shot: d, number: dsLabels.get(d.id) ?? d.label })}>{dsLabels.get(d.id) ?? d.label}</button>
      <button type="button" className="lb-csshot-text lb-csshot-open" onClick={() => setDsDialog({ kind: 'edit', shot: d, number: dsLabels.get(d.id) ?? d.label })}>{[sizeName(d.size), d.description].filter(Boolean).join(', ') || 'No description'}</button>
      <span className="lb-row lb-csshot-end">
        {d.minutes != null && <Badge kind="plain">{timeText(d.minutes)}</Badge>}
        {d.silent && <Badge kind="plain">SILENT</Badge>}
        <Badge kind="plain">{d.kind === 'pickup' ? 'Pickup' : 'Extra'}</Badge>
        {statusEd && !wrapped ? <OkTake shot={d} table="day_shots" onSaved={() => void qc.invalidateQueries({ queryKey: ['day-shots', pid] })} onError={setError} /> : d.ok_take ? <Badge kind="plain">OK take {d.ok_take}</Badge> : null}
        {statusEd && !wrapped ? (
          <span className="lb-seg lb-fill" role="group" aria-label={`Status of ${dsLabels.get(d.id) ?? d.label}`}>
            {(['planned', 'done', 'dropped', 'skipped'] as ShotStatus[]).map((st) => <button key={st} type="button" aria-pressed={d.status === st} onClick={() => void setShotStatus(d.id, st, 'day_shots')}>{STATUS_TEXT[st]}</button>)}
          </span>
        ) : <Badge kind={d.status === 'planned' ? 'stale' : 'plain'}>{STATUS_TEXT[d.status]}</Badge>}
      </span>
    </div>
  )
  async function rebuildFile() {
    try {
      const data = await fetchProgress(pid)
      const input = buildProgressInput({ project: b.project.name, data, schedules, days: sched.data?.days ?? [], scenes: active.map((x) => ({ id: x.id, sort_order: x.sort_order, heading: x.heading, display_number: x.display_number })) })
      await refreshProgressFile(pid, input)
      void qc.invalidateQueries({ queryKey: ['progress-file', pid] })
    } catch { /* the file in Files is rebuilt at the next wrap or reopen */ }
  }
  async function wrapOrReopen(mode: 'wrap' | 'reopen') {
    setBusy(true); setError(null)
    try {
      if (mode === 'wrap') {
        const labels: Record<string, string> = {}, sl: Record<string, string> = {}
        for (const x of todayDS) { labels[x.id] = dsLabels.get(x.id) ?? x.label; const sc = active.find((a) => a.id === x.scene_id); if (sc) sl[sc.id] = lab(sc) }
        for (const x of dayShots) { labels[x.id] = labelOfShot(x); const sc = active.find((a) => a.id === x.scene_id); if (sc) sl[sc.id] = lab(sc) }
        const { error: e } = await supabase.rpc('wrap_day', { day: day!.id, wrap_time_in: wrapTime, notes_in: wrapNotes.trim(), labels, scene_labels: sl })
        if (e) throw e
      } else {
        const { error: e } = await supabase.rpc('reopen_day', { day: day!.id })
        if (e) throw e
      }
      setWrapOpen(null)
      void qc.invalidateQueries({ queryKey: ['shots', pid] }); void qc.invalidateQueries({ queryKey: ['day-shots', pid] }); await qc.invalidateQueries({ queryKey: ['progress', pid] })
      await rebuildFile()
    } catch (e) { setError(errText(e)) } finally { setBusy(false) }
  }

  async function start() {
    setBusy(true); setError(null)
    try {
      const { data, error: e } = await supabase.from('call_sheets').insert({ project_id: pid, day_id: day!.id }).select('id').single()
      if (e) throw e
      const { error: e2 } = await supabase.from('call_sheet_drafts').insert({ sheet_id: data.id, project_id: pid })
      if (e2) throw e2
      refresh()
    } catch (e) { setError(errText(e)) } finally { setBusy(false) }
  }
  /** Take a person off this call sheet, or put them back. Only this day's call sheet changes; the script, breakdown and lists stay as they are. */
  async function setNotCalled(id: string, out: boolean) {
    if (!sheet) return
    const cur = draft?.not_called ?? [], next = out ? [...new Set([...cur, id])] : cur.filter((x) => x !== id)
    setBusy(true); setError(null)
    try {
      const { error: e } = await supabase.from('call_sheet_drafts').update({ not_called: next }).eq('sheet_id', sheet.id)
      if (e) throw e
      refresh()
    } catch (e) { setError(errText(e)) } finally { setBusy(false) }
  }
  async function saveDetails() {
    if (!sheet || !edit) return
    const bad = checkDayTimes(edit)
    if (bad.start || bad.end) { setError(bad.start ?? bad.end ?? null); return }
    setBusy(true); setError(null)
    try {
      const { error: e } = await supabase.from('call_sheet_drafts').upsert({ sheet_id: sheet.id, project_id: pid, general_call: edit.general_call, shoot_start: edit.shoot_start, shoot_end: edit.shoot_end, hospital: edit.hospital.trim(), notes: edit.notes, base_location_id: edit.base_location_id || null, call_times: cleanTimes(edit.call_times) })
      if (e) throw e
      setEdit(null); refresh()
    } catch (e) { setError(errText(e)) } finally { setBusy(false) }
  }
  async function publish() {
    if (!sheet || !live) return
    setBusy(true); setError(null)
    try {
      const { error: e } = await supabase.rpc('publish_call_sheet', { sid: sheet.id, snap: live, note_in: '' })
      if (e) throw e
      refresh()
    } catch (e) { setError(errText(e)) } finally { setBusy(false) }
  }
  async function pdf(size: 'a4') {
    if (!showing) return
    setBusy(true); setError(null)
    try {
      const blob = await callSheetPdf(showing, { size, sentBy: nameOf(sheet?.published_by ?? null), sentAt: sheet?.published_at ?? null, draft: !published, locked: Boolean(sheet?.locked) })
      const url = URL.createObjectURL(blob); const a = document.createElement('a')
      a.href = url; a.download = `call-sheet-day-${dayNo}.pdf`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 2000)
    } catch (e) { setError(errText(e)) } finally { setBusy(false) }
  }

  const s = showing
  return (
    <>
      <PageHeader title="Call sheets"
        info={sheet && s ? <><span>Shoot day <b>{s.day_no}</b> of {s.day_count}, {formatDate(s.date, true)}</span><SheetState sheet={sheet} /></> : undefined}
        menu={sheet && s && canDownload(b, 'callsheet') ? [{ label: 'Download PDF', icon: 'download', disabled: busy, onClick: () => void pdf('a4') }] : undefined}
        quick={<>
          <button className="lb-btn" onClick={() => setSp({})}>All shoot days</button>
        </>} />
      {error && <p className="lb-error" role="alert">{error}</p>}
      {!sheet && !editor && <EmptyState title="This call sheet has not been published">When it is published it appears here.</EmptyState>}
      {!sheet && editor && (
        <EmptyState title="No call sheet for this day yet" action={<button className="lb-btn lb-btn--primary" disabled={busy} onClick={() => void start()}>Start the call sheet</button>}>
          It fills in from the shoot day, the breakdown and the cast and crew list. You add the general call, the nearest hospital and notes, then publish it.
        </EmptyState>
      )}
      {sheet && s && (
        <>
          <div className="lb-spread">
            <div>
              <h2 className="lb-heading" style={{ margin: 0 }}>Call sheet, shoot day {s.day_no} of {s.day_count}</h2>
              <span className="lb-caption">{formatDate(s.date, true)}, {s.schedule}</span>
            </div>
            <span className="lb-row">
              <SheetState sheet={sheet} />
              {published && <span className="lb-caption">published {when(sheet.published_at)}{nameOf(sheet.published_by) ? ` by ${nameOf(sheet.published_by)}` : ''}</span>}
            </span>
          </div>

          {editor && (
            <section className="lb-card lb-stack" style={{ padding: 16 }} aria-label="Lock and publish">
              <div className="lb-spread">
                <div>
                  <h3 className="lb-heading" style={{ margin: 0 }}>{published ? 'Published' : sheet.locked ? 'Ready to publish' : 'Being edited'}</h3>
                  <span className="lb-caption">
                    {published ? 'The crew can read this call sheet. To change it, unlock it: it goes back to editing and the crew cannot see it until you publish it again.'
                      : sheet.locked ? 'This call sheet is locked. Publish it so the crew can read it, or publish all the call sheets of the block together from the list of shoot days.'
                        : 'Nobody else can see this call sheet. Lock it when it is ready to be published.'}
                  </span>
                </div>
                <span className="lb-row">
                  <LockToggle sheetId={sheet.id} locked={sheet.locked} published={published} refresh={refresh} onError={setError} warning={warningFor(sheet.day_id, sheet.id)} />
                  {!published && <button className="lb-btn lb-btn--primary" disabled={busy || !sheet.locked} onClick={() => void publish()}>Publish</button>}
                </span>
              </div>
              {!sheet.locked && !published && <p className="lb-caption">Lock this call sheet to publish it.</p>}
              {!b.project.script_locked && <p className="lb-caption"><Icon name="warn" /> The script is not locked, so scene numbers can still change.</p>}
            </section>
          )}

          {statusEd && !wrapped && unwrappedBefore.length > 0 && (
            <Banner kind="alert" lead={`${unwrappedBefore.length === 1 ? 'An earlier day was' : 'Earlier days were'} not wrapped.`}>
              {unwrappedBefore.map((d) => `Day ${days.indexOf(d) + 1} (${formatDate(d.day_date, true)})`).join(', ')} {unwrappedBefore.length === 1 ? 'has' : 'have'} shots but no wrap. Wrap {unwrappedBefore.length === 1 ? 'it' : 'them'} so the shots are recorded in the progress report.
              {' '}{unwrappedBefore.map((d) => <button key={d.id} type="button" className="lb-btn lb-btn--sm" style={{ marginLeft: 6 }} onClick={() => setSp({ day: d.id })}>Open day {days.indexOf(d) + 1}</button>)}
            </Banner>
          )}
          {(statusEd || wrapped) && (
            <section className="lb-card lb-stack" style={{ padding: 16 }} aria-label="Wrap the day">
              <div className="lb-spread">
                <div>
                  <h3 className="lb-heading" style={{ margin: 0 }}>{wrapped ? 'Day wrapped' : 'Wrap the day'}</h3>
                  <span className="lb-caption">
                    {wrapped ? `Wrapped ${wrapped.wrap_time ? 'at ' + wrapped.wrap_time + ' ' : ''}by ${nameOf(wrapped.wrapped_by) || 'someone'}. The shots of this day are locked and the day is in the progress report.${wrapped.notes ? ' Notes: ' + wrapped.notes : ''}`
                      : `When shooting is over, wrap the day. Shots still planned become skipped and the day goes into the progress report (${counts.planned} still planned).`}
                  </span>
                </div>
                {statusEd && (wrapped
                  ? <button className="lb-btn" disabled={busy} onClick={() => setWrapOpen('reopen')}>Reopen the day</button>
                  : <button className="lb-btn lb-btn--primary" disabled={busy} onClick={() => { setWrapTime(new Date().toTimeString().slice(0, 5)); setWrapNotes(''); setWrapOpen('wrap') }}>Wrap the day</button>)}
              </div>
            </section>
          )}

          {editor && !sheet.locked && (
            <section className="lb-card lb-stack" style={{ padding: 16 }} aria-label="Details">
              <div className="lb-spread"><h3 className="lb-heading" style={{ margin: 0 }}>Details you add</h3>{!edit && <button className="lb-btn lb-btn--sm" onClick={() => setEdit({ general_call: draft?.general_call ?? '', shoot_start: draft?.shoot_start ?? '', shoot_end: draft?.shoot_end ?? '', hospital: draft?.hospital ?? '', notes: draft?.notes ?? '', base_location_id: draft?.base_location_id ?? '', call_times: draft?.call_times ?? {} })}><Icon name="pencil" /> Edit details</button>}</div>
              {edit ? (
                <>
                  <div className="lb-shotgrid">
                    <div className="lb-field"><label htmlFor="cs-call">General crew call</label><input id="cs-call" type="time" className="lb-input" value={edit.general_call} onChange={(e) => setEdit({ ...edit, general_call: e.target.value })} /></div>
                    <div className="lb-field"><label htmlFor="cs-start">Shooting starts</label><input id="cs-start" type="time" className="lb-input" value={edit.shoot_start} min={edit.general_call || undefined} aria-invalid={Boolean(checkDayTimes(edit).start)} onChange={(e) => setEdit({ ...edit, shoot_start: e.target.value })} />{checkDayTimes(edit).start && <span className="lb-caption" role="alert">{checkDayTimes(edit).start}</span>}</div>
                    <div className="lb-field"><label htmlFor="cs-end">Shooting ends</label><input id="cs-end" type="time" className="lb-input" value={edit.shoot_end} min={edit.shoot_start || edit.general_call || undefined} aria-invalid={Boolean(checkDayTimes(edit).end)} onChange={(e) => setEdit({ ...edit, shoot_end: e.target.value })} />{checkDayTimes(edit).end && <span className="lb-caption" role="alert">{checkDayTimes(edit).end}</span>}</div>
                    <div className="lb-field"><label htmlFor="cs-hosp">Nearest hospital</label><input id="cs-hosp" className="lb-input" maxLength={300} value={edit.hospital} onChange={(e) => setEdit({ ...edit, hospital: e.target.value })} placeholder="Name, address, phone" /></div>
                  </div>
                  {(locQ.data?.locs.length ?? 0) > 0 && (
                    <div className="lb-field"><label htmlFor="cs-base">Crew meets at</label>
                      <select id="cs-base" className="lb-input" value={edit.base_location_id} onChange={(e) => setEdit({ ...edit, base_location_id: e.target.value })}>
                        <option value="">Same as the shoot day{day?.location ? ` (${day.location})` : ', else the first scene'}</option>
                        {(locQ.data?.locs ?? []).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                      </select>
                      <span className="lb-caption">This place is the unit base and is listed first on the call sheet.</span></div>
                  )}
                  <div className="lb-field"><label htmlFor="cs-notes">Notes</label><textarea id="cs-notes" className="lb-input lb-textarea" rows={3} maxLength={2000} value={edit.notes} onChange={(e) => setEdit({ ...edit, notes: e.target.value })} placeholder="Parking, catering, safety, anything the crew needs" /></div>
                  {live && (live.cast.some((c) => !c.id.startsWith('name:')) || live.crew.length > 0) && (
                    <div className="lb-field"><span className="lb-label">Call and make-up times for this day</span>
                      <span className="lb-caption">Empty means the general call. These times belong to this call sheet only.</span>
                      <div className="lb-stack" style={{ gap: 4 }}>
                        {[...live.cast.filter((c) => !c.id.startsWith('name:')).map((c) => ({ id: c.id, label: `${c.character}${c.actor ? ` (${c.actor})` : ''}`, hint: needHint(c.id) })), ...live.crew.flatMap((d) => d.people.map((p) => ({ id: p.id, label: `${p.name}${p.role ? `, ${p.role}` : ''}` })))].map((p) => (
                          <div key={p.id} className="lb-row" style={{ alignItems: 'center' }}>
                            <span style={{ flex: '1 1 160px', minWidth: 0 }}>{p.label}{(p as { hint?: string }).hint ? <span className="lb-caption" style={{ display: 'block' }}>{(p as { hint?: string }).hint}</span> : null}</span>
                            <input aria-label={`Call time, ${p.label}`} type="time" className="lb-input" style={{ width: 120 }} value={edit.call_times[p.id]?.call ?? ''} onChange={(e) => setEdit({ ...edit, call_times: { ...edit.call_times, [p.id]: { ...edit.call_times[p.id], call: e.target.value } } })} />
                            <input aria-label={`Make-up time, ${p.label}`} type="time" className="lb-input" style={{ width: 120 }} value={edit.call_times[p.id]?.makeup ?? ''} onChange={(e) => setEdit({ ...edit, call_times: { ...edit.call_times, [p.id]: { ...edit.call_times[p.id], makeup: e.target.value } } })} />
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                  <div className="lb-row"><button className="lb-btn lb-btn--primary" disabled={busy || Boolean(checkDayTimes(edit).start || checkDayTimes(edit).end)} onClick={() => void saveDetails()}>Save details</button><button className="lb-btn" onClick={() => setEdit(null)}>Cancel</button></div>
                </>
              ) : <p className="lb-caption">The general call, nearest hospital and notes. The location comes from the shoot day, the scenes and cast from the schedule and breakdown, and the people from Cast and crew. Call and make-up times are set here, per day.</p>}
            </section>
          )}

          <div className="lb-cs-cards">
            <section className="lb-card lb-stack" style={{ padding: 16 }}><span className="lb-label">General crew call</span><span className="lb-bigtime">{s.general_call || <span className="lb-muted">Not set</span>}</span>{(s.shoot_start || s.shoot_end) && <span className="lb-caption">Shooting {s.shoot_start || '–'} to {s.shoot_end || '–'}</span>}{totalMinutes > 0 && <span className="lb-caption">Time the shots need {timeText(totalMinutes)}</span>}{(() => { const have = shootWindow(s.shoot_start, s.shoot_end); return have != null && <span className="lb-caption" style={totalMinutes > have ? { color: 'var(--lb-danger, #b3261e)', fontWeight: 600 } : undefined}>Shooting time chosen {timeText(have)}{totalMinutes > have ? `, ${timeText(totalMinutes - have)} short` : ''}</span> })()}</section>
            <section className="lb-card lb-stack" style={{ padding: 16 }}><span className="lb-label">Location</span><strong>{locationLine(s) || <span className="lb-muted">Not set</span>}</strong><span className="lb-caption">Date {formatDate(s.date, true)}</span></section>
            <section className="lb-card lb-stack" style={{ padding: 16 }}><span className="lb-label">Scenes of the day</span>
              <span className="lb-row">{s.scenes.length ? s.scenes.map((x) => <span key={x.id}><SceneChip n={x.number} /></span>) : <span className="lb-muted">None yet</span>}</span></section>
            <section className="lb-card lb-stack" style={{ padding: 16 }}><span className="lb-label">Nearest hospital</span><strong>{s.hospital || <span className="lb-muted">Not set</span>}</strong>{s.hospital.trim() && <a className="lb-btn lb-btn--sm" style={{ alignSelf: 'flex-start' }} href={platformMapsUrl(googleMapsUrl(s.hospital.trim()))} target="_blank" rel="noopener noreferrer">Open in Maps</a>}</section>
          </div>

          {s.locations && s.locations.length > 0 && (
            <section className="lb-card lb-stack" style={{ padding: 16 }} aria-label="Locations">
              <div className="lb-spread">
                <h3 className="lb-heading" style={{ margin: 0 }}>{s.locations.length > 1 ? 'Locations' : 'Location'}</h3>
                {s.locations.length > 1 && <Badge kind="stale">Multiple locations {s.locations.length}</Badge>}
              </div>
              {s.locations.length > 1 && <p className="lb-caption">This day is shot in {s.locations.length} places. Unit base: <b>{s.locations.find((l) => l.base)?.code} {s.locations.find((l) => l.base)?.name}</b>. Each scene below shows the letter of its location.</p>}
              {s.locations.map((l) => (
                <div key={l.id} className={'lb-csloc'}>
                  <span className="lb-row" style={{ gap: 8 }}>
                    {s.locations!.length > 1 && <span className="lb-scene">{l.code}</span>}
                    <strong>{l.name}</strong>{l.base && s.locations!.length > 1 && <Badge kind="plain">Unit base</Badge>}
                    <a className="lb-btn lb-btn--sm" href={platformMapsUrl(l.map_url)} target="_blank" rel="noopener noreferrer">Open in Maps</a>
                  </span>
                  {l.address && <span className="lb-caption">{l.address}</span>}
                  {l.parking && <span><span className="lb-label">Parking and unit base</span><br />{l.parking}</span>}
                  {l.access && <span><span className="lb-label">Access and restrictions</span><br />{l.access}</span>}
                  {l.hospital && <span><span className="lb-label">Nearest hospital</span><br />{l.hospital} <a href={platformMapsUrl(l.hospital_map_url)} target="_blank" rel="noopener noreferrer">Open in Maps</a></span>}
                  {l.weather && <span><span className="lb-label">Weather</span><br />{l.weather}</span>}
                  {s.locations!.length > 1 && l.scene_ids.length > 0 && <span className="lb-caption">Scenes: {l.scene_ids.map((id) => s.scenes.find((x) => x.id === id)?.number).filter(Boolean).join(', ')}</span>}
                </div>
              ))}
              {s.locations.some((l) => l.weather) && <span className="lb-caption">{MET_CREDIT}</span>}
            </section>
          )}

          <section className="lb-card lb-stack" style={{ padding: 16 }} aria-label="Scenes and shots">
            <div className="lb-spread"><h3 className="lb-heading" style={{ margin: 0 }}>Scenes and shots</h3>{dayShots.length > 0 && <span className="lb-caption">{counts.done} done, {counts.dropped} dropped, {counts.skipped} skipped, {counts.planned} planned</span>}</div>
            {s.scenes.length === 0 ? <p className="lb-caption">No scenes are on this shoot day.</p> : s.scenes.map((x) => {
              const sc = active.find((a) => a.id === x.id), si = sc ? active.indexOf(sc) : -1
              const list = sc ? dayShots.filter((y) => y.scene_id === sc.id) : []
              return (
                <div key={x.id} className="lb-stack" style={{ gap: 6 }}>
                  <div className={'lb-csrow'}>
                    <SceneChip n={x.number} />
                    <span className="lb-stack" style={{ gap: 2 }}><strong>{x.heading || 'No heading'}</strong>
                      <span className="lb-caption">{[x.loc ? `Location ${x.loc}` : '', x.ie, x.tod, x.pages && `${x.pages} pages`, x.partial, x.cast.length ? x.cast.join(', ') : ''].filter(Boolean).join('  ·  ')}</span></span>
                  </div>
                  {sc && list.map((y) => (
                    <Fragment key={y.id}>
                    <div className={'lb-csshot lb-csshot--nested' + (y.status === 'dropped' ? ' is-dropped' : '')}>
                      <button type="button" className="lb-stag lb-csshot-open" aria-label="Open shot" onClick={() => setShotOpen(y.id)}>{shotLabel(sc, si, (shotsQ.data ?? []).filter((z) => z.scene_id === sc.id).findIndex((z) => z.id === y.id) + 1)}</button>
                      <button type="button" className="lb-csshot-text lb-csshot-open" onClick={() => setShotOpen(y.id)}>{[sizeName(y.size), y.description].filter(Boolean).join(', ') || 'No description'}</button>
                      <span className="lb-row lb-csshot-end">
                        {y.minutes != null && <Badge kind="plain">{timeText(y.minutes)}</Badge>}
                        {y.silent && <Badge kind="plain">SILENT</Badge>}
                        {addPickupButton(y)}
                        {statusEd && !wrapped ? <OkTake shot={y} onSaved={() => void qc.invalidateQueries({ queryKey: ['shots', pid] })} onError={setError} /> : y.ok_take ? <Badge kind="plain">OK take {y.ok_take}</Badge> : null}
                        {statusEd && !wrapped ? (
                          <span className="lb-seg lb-fill" role="group" aria-label={`Status of shot ${y.description || ''}`.trim()}>
                            {(['planned', 'done', 'dropped', 'skipped'] as ShotStatus[]).map((st) => <button key={st} type="button" aria-pressed={y.status === st} onClick={() => void setShotStatus(y.id, st)}>{STATUS_TEXT[st]}</button>)}
                          </span>
                        ) : <Badge kind={y.status === 'planned' ? 'stale' : 'plain'}>{STATUS_TEXT[y.status]}</Badge>}
                      </span>
                    </div>
                    {todayDS.filter((d) => d.parent_shot_id === y.id).map((d) => dsRow(d))}
                    </Fragment>
                  ))}
                </div>
              )
            })}
          </section>

          {(canAddDs || dsLoose.length > 0) && (
            <section className="lb-card lb-stack" style={{ padding: 16 }} aria-label="Extra shots">
              <div className="lb-spread"><h3 className="lb-heading" style={{ margin: 0 }}>Extra shots for today</h3>{dsLoose.length > 0 && <span className="lb-caption">{dsLoose.length}</span>}</div>
              {dsLoose.length === 0 ? <p className="lb-caption">Shots from any scene of the script that you add for this day only. A pickup is added with the Add pickup button on a shot above.</p> : dsLoose.map((d) => dsRow(d, false))}
              {canAddDs && <div><button type="button" className="lb-btn" onClick={() => setDsDialog({ kind: 'extra' })}>Add extra shots for today</button></div>}
            </section>
          )}

          <section className="lb-card lb-stack" style={{ padding: 16 }} aria-label="Skipped shots">
            <div className="lb-spread"><h3 className="lb-heading" style={{ margin: 0 }}>Skipped shots</h3><span className="lb-caption">{skippedBefore.length + skippedDsBefore.length}</span></div>
            {skippedBefore.length + skippedDsBefore.length === 0 ? <p className="lb-caption">No shot of this block was skipped on an earlier day.</p> : (
              <>
                <p className="lb-caption">Shots planned for an earlier day of this block that were not shot.</p>
                {skippedBefore.map(({ x, d }) => (
                  <div key={x.id} className="lb-csshot lb-csshot--nested">
                    <button type="button" className="lb-stag lb-csshot-open" aria-label="Open shot" onClick={() => setShotOpen(x.id)}>{labelOfShot(x)}</button>
                    <button type="button" className="lb-csshot-text lb-csshot-open" onClick={() => setShotOpen(x.id)}>{[sizeName(x.size), x.description].filter(Boolean).join(', ') || 'No description'}</button>
                    <span className="lb-row lb-csshot-end">{addPickupButton(x)}<Badge kind="plain">Skipped</Badge><span className="lb-caption">Day {days.indexOf(d) + 1} · {formatDate(d.day_date, true)}</span></span>
                  </div>
                ))}
                {skippedDsBefore.map(({ d, day: dd }) => (
                  <div key={d.id} className="lb-csshot lb-csshot--nested">
                    <span className="lb-stag">{dsLabels.get(d.id) ?? d.label}</span>
                    <span className="lb-csshot-text">{[sizeName(d.size), d.description].filter(Boolean).join(', ') || 'No description'}</span>
                    <span className="lb-row lb-csshot-end"><Badge kind="plain">{d.kind === 'pickup' ? 'Pickup' : 'Extra'}</Badge><Badge kind="plain">Skipped</Badge><span className="lb-caption">Day {days.indexOf(dd) + 1} · {formatDate(dd.day_date, true)}</span></span>
                  </div>
                ))}
              </>
            )}
          </section>

          <section className="lb-card lb-stack" style={{ padding: 16 }} aria-label="Cast">
            <h3 className="lb-heading" style={{ margin: 0 }}>Cast</h3>
            {s.cast.length === 0 ? <p className="lb-caption">The breakdown lists no cast for these scenes.</p> : (
              <div className="lb-cstable">
                <span className="lb-th">Character</span><span className="lb-th">Actor</span><span className="lb-th">Make-up</span><span className="lb-th">Call</span>
                {s.cast.map((c) => (
                  <div key={c.id} className={'lb-csrow lb-csrow--table'} style={{ display: 'contents' }}>
                    <span>{c.character}{c.look && <span className="lb-caption" style={{ display: 'block' }}>Look: {c.look}</span>}{canTrim && <button type="button" className="lb-btn lb-btn--sm lb-btn--quiet" disabled={busy} aria-label={`Not needed on this day: ${c.character}`} onClick={() => void setNotCalled(c.id, true)}>Not needed</button>}</span><span>{c.actor || <span className="lb-muted">Not cast yet</span>}</span><span>{c.makeup || '–'}</span><span>{c.call || s.general_call || '–'}</span>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="lb-card lb-stack" style={{ padding: 16 }} aria-label="Crew">
            <h3 className="lb-heading" style={{ margin: 0 }}>Crew</h3>
            {s.crew.length === 0 ? <p className="lb-caption">No crew are listed yet. Add people in Cast and crew.</p> : s.crew.map((d) => (
              <div key={d.department} className="lb-stack" style={{ gap: 2 }}>
                <span className="lb-label">{d.department}</span>
                {d.people.map((p) => (
                  <div key={p.id} className={'lb-cscrew'}>
                    <span>{p.role || <span className="lb-muted">No role</span>}</span><span>{p.name}{canTrim && <button type="button" className="lb-btn lb-btn--sm lb-btn--quiet" style={{ marginLeft: 8 }} disabled={busy} aria-label={`Not needed on this day: ${p.name}`} onClick={() => void setNotCalled(p.id, true)}>Not needed</button>}</span><span>{p.call || s.general_call || '–'}</span>
                  </div>
                ))}
              </div>
            ))}
          </section>

          {canTrim && (draft?.not_called?.length ?? 0) > 0 && (
            <section className="lb-card lb-stack" style={{ padding: 16 }} aria-label="Not called">
              <h3 className="lb-heading" style={{ margin: 0 }}>Not called on this day</h3>
              <p className="lb-caption">These people are in the scenes or the lists but are left off this call sheet. The crew does not see this list.</p>
              {[...(everyone?.cast ?? []).map((c) => ({ id: c.id, label: `${c.character}${c.actor ? ` (${c.actor})` : ''}` })), ...(everyone?.crew ?? []).flatMap((d) => d.people.map((p) => ({ id: p.id, label: `${p.name}${p.role ? `, ${p.role}` : ''}` })))]
                .filter((x) => draft?.not_called?.includes(x.id)).map((x) => (
                  <div key={x.id} className="lb-spread"><span>{x.label}</span><button type="button" className="lb-btn lb-btn--sm" disabled={busy} onClick={() => void setNotCalled(x.id, false)}>Add back</button></div>
                ))}
            </section>
          )}

          {s.notes && (
            <section className="lb-card lb-stack" style={{ padding: 16 }} aria-label="Notes"><h3 className="lb-heading" style={{ margin: 0 }}>Notes</h3><p style={{ whiteSpace: 'pre-wrap' }}>{s.notes}</p></section>
          )}

        </>
      )}
      {shotOpen && <ShotWindow shotId={shotOpen} onClose={() => setShotOpen(null)} />}
      {dsDialog && (
        <DayShotDialog mode={dsDialog} pid={pid} dayId={day.id} scenes={active} shots={shotsQ.data ?? []} position={nextDsPosition} editable={canAddDs}
          parentNumber={(sh) => labelOfShot(sh)} onClose={() => setDsDialog(null)} onSaved={() => void qc.invalidateQueries({ queryKey: ['day-shots', pid] })} />
      )}
      {wrapOpen === 'wrap' && (
        <Dialog title="Wrap the day" onClose={() => { if (!busy) setWrapOpen(null) }}>
          <div className="lb-stack">
            <p>{counts.planned} {counts.planned === 1 ? 'shot is' : 'shots are'} still planned. {counts.planned === 1 ? 'It becomes' : 'They become'} skipped. The day goes into the progress report and its shots are locked. You can reopen the day later.</p>
            <div className="lb-field"><label htmlFor="wrap-time">Wrap time</label><input id="wrap-time" type="time" className="lb-input" value={wrapTime} onChange={(e) => setWrapTime(e.target.value)} /></div>
            <div className="lb-field"><label htmlFor="wrap-notes">Notes for the editor (optional)</label><textarea id="wrap-notes" className="lb-input lb-textarea" rows={3} maxLength={2000} value={wrapNotes} onChange={(e) => setWrapNotes(e.target.value)} /></div>
            {error && <p className="lb-error" role="alert">{error}</p>}
            <div className="lb-actions"><button className="lb-btn" disabled={busy} onClick={() => setWrapOpen(null)}>Cancel</button><button className="lb-btn lb-btn--primary" disabled={busy} onClick={() => void wrapOrReopen('wrap')}>{busy ? 'Wrapping' : 'Wrap the day'}</button></div>
          </div>
        </Dialog>
      )}
      {wrapOpen === 'reopen' && (
        <Dialog title="Reopen the day?" onClose={() => { if (!busy) setWrapOpen(null) }}>
          <div className="lb-stack">
            <p>The day comes out of the progress report and its shots can be changed again. Shots skipped at the wrap go back to planned. Wrapping again skips them again.</p>
            {error && <p className="lb-error" role="alert">{error}</p>}
            <div className="lb-actions"><button className="lb-btn" disabled={busy} onClick={() => setWrapOpen(null)}>Keep it wrapped</button><button className="lb-btn lb-btn--danger" disabled={busy} onClick={() => void wrapOrReopen('reopen')}>{busy ? 'Reopening' : 'Reopen the day'}</button></div>
          </div>
        </Dialog>
      )}
    </>
  )
}
