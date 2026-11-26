import { useMemo, useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import type { Ctx } from './ProjectLayout'
import { ShotWorkspace } from './ShotWorkspace'
import { isOwnerOrAdmin, useScenes } from '../lib/project'
import { canEditShotsFor, useShots } from '../lib/shots'
import { framePaths, totalBytes, useFrames, useSignedUrls, type Frame } from '../lib/storyboard'

/**
 * The shot window of the Shots page, opened from anywhere (the call sheet, for one) without leaving the page.
 * It looks up everything the window needs, the same way the Shots page does. Previous and Next stay in the shot's scene.
 */
export function ShotWindow({ shotId, onClose }: { shotId: string; onClose: () => void }) {
  const { b, pid } = useOutletContext<Ctx>()
  const qc = useQueryClient()
  const [id, setId] = useState(shotId)
  const scenesQ = useScenes(pid)
  const shotsQ = useShots(pid)
  const scenes = useMemo(() => scenesQ.data ?? [], [scenesQ.data])
  const shots = useMemo(() => shotsQ.data ?? [], [shotsQ.data])
  const framesQ = useFrames(pid)
  const frames = useMemo(() => framesQ.data ?? new Map<string, Frame>(), [framesQ.data])
  const urls = useSignedUrls(useMemo(() => [...frames.values()].flatMap(framePaths), [frames])).data
  const shot = shots.find((s) => s.id === id)
  const scene = shot ? scenes.find((s) => s.id === shot.scene_id) : undefined
  if (!shot || !scene) return null
  const capMb = b.project.image_cap_mb ?? 200
  const used = totalBytes(frames.values())
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['shots', pid] })
    void qc.invalidateQueries({ queryKey: ['frames', pid] }); void qc.invalidateQueries({ queryKey: ['signed'] })
  }
  return (
    <ShotWorkspace
      key={shot.id} tab="details" readOnly
      shot={shot} scene={scene} sceneIndex={scenes.findIndex((s) => s.id === scene.id)}
      inScene={shots.filter((s) => s.scene_id === scene.id)} after={null}
      onClose={onClose} onSaved={refresh} openShot={setId}
      frame={frames.get(shot.id)} urls={urls} ratio={b.project.aspect_ratio ?? '16:9'} pid={pid}
      usedByOthers={used - (frames.get(shot.id)?.bytes ?? 0)} capBytes={capMb * 1048576}
      showUsage={isOwnerOrAdmin(b)} canEditFrame={canEditShotsFor(b, shot.team_id)}
    />
  )
}
