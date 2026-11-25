import { isOwnerOrAdmin, levelFor, type Bundle } from './project'
import type { SectionKey } from './types'

/**
 * Downloads (PDFs and script files), by the owner's rule: only a person with Read, Write may download, and a team downloads only the
 * breakdown sheets, the call sheets or its own department's pages. The one exception: the call sheets, which everyone in the cast and the
 * crew who can open them may download. This only decides which
 * buttons the screen offers; the pages themselves are protected by the database.
 */
export type DownloadKind = 'script' | 'shots' | 'breakdown' | 'callsheet' | 'cast' | 'props' | 'gear' | 'schedule' | 'locations' | 'bible' | 'makeup' | 'camera' | 'lighting'

const SECTION: Record<DownloadKind, SectionKey> = {
  camera: 'camera', lighting: 'lighting',
  script: 'script', shots: 'shots', breakdown: 'breakdown', callsheet: 'call_sheets', cast: 'cast_crew',
  props: 'props', gear: 'equipment', schedule: 'schedule', locations: 'locations', bible: 'bible', makeup: 'makeup_hair',
}

/** A person who writes in a department: its head, or someone the head gave Read, Write. The Cast department never writes. */
export const isWriter = (b: Bundle): boolean =>
  b.myLinks.some((l) => (l.is_hod || l.can_edit) && b.teams.find((t) => t.id === l.team_id)?.role_tag !== 'acting')

export function canDownload(b: Bundle, kind: DownloadKind): boolean {
  if (isOwnerOrAdmin(b)) return true
  const level = levelFor(b, SECTION[kind])
  if (kind === 'callsheet') return level !== 'none'   // everyone who can open the call sheets, cast included
  if (!isWriter(b)) return false
  // the breakdown sheets are for every writer who can open them; everything else only where the department edits
  return kind === 'breakdown' ? level !== 'none' : level === 'edit'
}
