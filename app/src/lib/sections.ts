import type { SectionKey } from './types'

// path: URL segment. key: the permission section the owner controls (null = fixed rule).
export interface SectionDef {
  path: string; label: string; icon: string; key: SectionKey | null
  fixed?: 'everyone' | 'team' | 'export'
  phoneSlot?: 'home' | 'shots' | 'call'
}

export const SECTIONS: SectionDef[] = [
  { path: '', icon: 's_overview', label: 'Overview', key: null, fixed: 'everyone', phoneSlot: 'home' },
  { path: 'script', icon: 's_script', label: 'Script', key: 'script' },
  { path: 'shots', icon: 's_shots', label: 'Shots', key: 'shots', phoneSlot: 'shots' },
  { path: 'locations', icon: 's_locations', label: 'Locations', key: 'locations' },
  { path: 'props', icon: 's_props', label: 'Props', key: 'props' },
  { path: 'equipment', icon: 's_equipment', label: 'Gear', key: 'equipment' },
  { path: 'makeup-hair', icon: 's_makeup', label: 'Makeup and hair', key: 'makeup_hair' },
  { path: 'camera', icon: 's_camera', label: 'Camera', key: 'camera' },
  { path: 'lighting', icon: 's_lighting', label: 'Lighting and grip', key: 'lighting' },
  { path: 'continuity', icon: 's_continuity', label: 'Continuity', key: 'continuity' },
  { path: 'schedule', icon: 's_schedule', label: 'Schedule', key: 'schedule' },
  { path: 'moodboard', icon: 's_moodboard', label: 'Mood board', key: 'moodboard' },
  { path: 'breakdown', icon: 's_breakdown', label: 'Breakdown', key: 'breakdown' },
  { path: 'callsheets', icon: 's_callsheets', label: 'Call sheets', key: 'call_sheets', phoneSlot: 'call' },
  { path: 'files', icon: 's_files', label: 'Files', key: 'files' },
  { path: 'bible', icon: 's_bible', label: 'Project bible', key: 'bible' },
  { path: 'cast', icon: 's_cast', label: 'Cast and crew', key: 'cast_crew' },
  { path: 'team', icon: 's_team', label: 'Team and access', key: null, fixed: 'team' },
  { path: 'export', icon: 's_export', label: 'Export and settings', key: null, fixed: 'export' },
]

export const SECTION_LABELS: Record<SectionKey, string> = {
  script: 'Script', shots: 'Shot list and storyboard', cast_crew: 'Cast and crew',
  props: 'Props', equipment: 'Gear', breakdown: 'Breakdown', schedule: 'Schedule', call_sheets: 'Call sheets', bible: 'Project bible', locations: 'Locations', files: 'Files', moodboard: 'Mood board', makeup_hair: 'Makeup and hair', continuity: 'Continuity', camera: 'Camera', lighting: 'Lighting and grip',
}
export const SECTION_KEYS = Object.keys(SECTION_LABELS) as SectionKey[]

// Order the ten default departments the way the database creates them.
export const DEPARTMENT_ORDER = ['Direction', 'Production', 'Camera', 'Lighting and grip', 'Sound', 'Art', 'Costume', 'Makeup and hair', 'VFX', 'Post', 'Acting']
