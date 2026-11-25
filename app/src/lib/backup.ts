// A full copy of one project, made in the browser by the owner or an admin: a zip with every table as JSON,
// the script as a Fountain file, and the storyboard pictures. Nothing is sent anywhere.
import { toFountainFile, type ExportScene } from './exportScript'
import type { Element } from './fountain'
import { BUCKET, framePaths, type Frame } from './storyboard'
import { MOOD_BUCKET, type MoodItem } from './bible'
import { LOC_BUCKET, type LocPhoto } from './locations'
import { CONT_BUCKET } from './continuity'
import { MAKEUP_BUCKET } from './makeupHair'
import { supabase } from './supabase'

export const BACKUP_VERSION = 1

async function rows(table: string, col: string, ids: string[] | string): Promise<unknown[]> {
  const q = supabase.from(table).select('*')
  const { data, error } = await (Array.isArray(ids) ? (ids.length ? q.in(col, ids) : Promise.resolve({ data: [], error: null })) : q.eq(col, ids))
  if (error) throw new Error(`${table}: ${error.message}`)
  return (data ?? []) as unknown[]
}

export type BackupProgress = (step: string) => void

export async function buildBackup(pid: string, projectName: string, progress: BackupProgress = () => undefined): Promise<{ blob: Blob; files: number; pictures: number }> {
  const { zipSync, strToU8 } = await import('fflate')
  progress('Reading the project')
  const [project] = await rows('projects', 'id', pid) as Record<string, unknown>[]
  const teams = await rows('teams', 'project_id', pid) as { id: string }[]
  const teamIds = teams.map((t) => t.id)
  const members = await rows('members', 'project_id', pid) as { id: string; account_id: string | null }[]
  const scenes = await rows('scenes', 'project_id', pid) as { id: string; number?: string; display_number: string | null; heading: string; status: string; revised_in: number | null; sort_order: number }[]
  const sceneIds = scenes.map((s) => s.id)
  const [access, memberTeams, texts, shots, frames, profiles, bible, mood, locs, locContacts, locScenes, locAvail, locPhotos, people, personContacts, teamRoles, personScenes, boards, boardScenes, boardImages, projectFiles, lookRows, lookPeople, lookScenes, lookPictures, contEntries, contScenes, contImages, deptGear, deptGearScenes, camReports, camTakes, camTests, camClips, lightDiagrams, lightFixtures, lightPracticals] = await Promise.all([
    rows('team_section_access', 'team_id', teamIds), rows('member_teams', 'team_id', teamIds), rows('scene_text', 'scene_id', sceneIds),
    rows('shots', 'project_id', pid), rows('storyboard_frames', 'project_id', pid),
    rows('profiles', 'id', members.map((m) => m.account_id).filter((x): x is string => Boolean(x))),
    rows('project_bible', 'project_id', pid), rows('moodboard_items', 'project_id', pid),
    rows('locations', 'project_id', pid), rows('location_contacts', 'project_id', pid),   // contacts come back only to those who may see them
    rows('location_scenes', 'project_id', pid), rows('location_availability', 'project_id', pid), rows('location_photos', 'project_id', pid),
    rows('cast_crew_rows', 'project_id', pid), rows('cast_crew_contacts', 'project_id', pid), rows('team_roles', 'project_id', pid), rows('person_scenes', 'project_id', pid),   // contacts come back only to those who may see them
    rows('mood_boards', 'project_id', pid), rows('mood_board_scenes', 'project_id', pid), rows('mood_board_images', 'project_id', pid), rows('project_files', 'project_id', pid),
    rows('makeup_hair_looks', 'project_id', pid), rows('makeup_hair_look_people', 'project_id', pid), rows('makeup_hair_look_scenes', 'project_id', pid), rows('makeup_hair_pictures', 'project_id', pid),   // empty for people who cannot read Makeup and hair
    rows('continuity_entries', 'project_id', pid), rows('continuity_entry_scenes', 'project_id', pid), rows('continuity_images', 'project_id', pid),
    rows('dept_gear_items', 'project_id', pid), rows('dept_gear_scenes', 'project_id', pid), rows('camera_reports', 'project_id', pid), rows('camera_report_takes', 'project_id', pid),   // empty for people who cannot read Camera
    rows('camera_tests', 'project_id', pid), rows('camera_test_clips', 'project_id', pid), rows('lighting_diagrams', 'project_id', pid), rows('lighting_fixtures', 'project_id', pid), rows('lighting_practicals', 'project_id', pid),
  ])
  const data = { app: 'LineBoard', version: BACKUP_VERSION, made_at: new Date().toISOString(), project, teams, team_section_access: access, members, member_teams: memberTeams, profiles, scenes, scene_text: texts, shots, storyboard_frames: frames, project_bible: bible, moodboard_items: mood, locations: locs, location_contacts: locContacts, location_scenes: locScenes, location_availability: locAvail, location_photos: locPhotos, cast_crew_rows: people, cast_crew_contacts: personContacts, team_roles: teamRoles, person_scenes: personScenes, mood_boards: boards, mood_board_scenes: boardScenes, mood_board_images: boardImages, project_files: projectFiles, makeup_hair_looks: lookRows, makeup_hair_look_people: lookPeople, makeup_hair_look_scenes: lookScenes, makeup_hair_pictures: lookPictures, continuity_entries: contEntries, continuity_entry_scenes: contScenes, continuity_images: contImages, dept_gear_items: deptGear, dept_gear_scenes: deptGearScenes, camera_reports: camReports, camera_report_takes: camTakes, camera_tests: camTests, camera_test_clips: camClips, lighting_diagrams: lightDiagrams, lighting_fixtures: lightFixtures, lighting_practicals: lightPracticals }

  const byScene = new Map((texts as { scene_id: string; elements: Element[] }[]).map((t) => [t.scene_id, t.elements]))
  const script: ExportScene[] = [...scenes].sort((a, b) => a.sort_order - b.sort_order).map((s) => ({
    number: s.display_number, heading: s.heading, omitted: s.status === 'omitted', elements: byScene.get(s.id) ?? [], revisedIn: s.revised_in,
  }))

  const files: Record<string, Uint8Array> = {
    'backup.json': strToU8(JSON.stringify(data, null, 2)),
    'script.fountain': strToU8(toFountainFile(script)),
    'README.txt': strToU8(`LineBoard backup of "${projectName}", made ${new Date().toLocaleString()}.\nbackup.json holds every table. script.fountain is the script. storyboard/ holds the frame pictures, moodboard/ the moodboard pictures, makeup-hair/ the Makeup and hair pictures and continuity/ the continuity pictures, under the same paths the database refers to.\n`),
  }
  const paths = (frames as Frame[]).flatMap(framePaths)
  let pictures = 0
  for (const [i, path] of paths.entries()) {
    progress(`Storyboard pictures ${i + 1} of ${paths.length}`)
    const { data: blob, error } = await supabase.storage.from(BUCKET).download(path)
    if (error || !blob) throw new Error(`A storyboard picture could not be downloaded (${path}).`)
    files['storyboard/' + path] = new Uint8Array(await blob.arrayBuffer()); pictures++
  }
  const moodPaths = [...new Set([...(mood as MoodItem[]).flatMap((m) => (m.image_path ? [m.image_path] : [])), ...(boardImages as { image_path: string }[]).map((x) => x.image_path)])]
  for (const [i, path] of moodPaths.entries()) {
    progress(`Moodboard pictures ${i + 1} of ${moodPaths.length}`)
    const { data: blob, error } = await supabase.storage.from(MOOD_BUCKET).download(path)
    if (error || !blob) throw new Error(`A moodboard picture could not be downloaded (${path}).`)
    files['moodboard/' + path] = new Uint8Array(await blob.arrayBuffer()); pictures++
  }
  const locPaths = (locPhotos as LocPhoto[]).map((p) => p.path)
  for (const [i, path] of locPaths.entries()) {
    progress(`Location pictures ${i + 1} of ${locPaths.length}`)
    const { data: blob, error } = await supabase.storage.from(LOC_BUCKET).download(path)
    if (error || !blob) throw new Error(`A location picture could not be downloaded (${path}).`)
    files['locations/' + path] = new Uint8Array(await blob.arrayBuffer()); pictures++
  }
  const contPaths = (contImages as { path: string }[]).map((p) => p.path)
  for (const [i, path] of contPaths.entries()) {
    progress(`Continuity pictures ${i + 1} of ${contPaths.length}`)
    const { data: blob, error } = await supabase.storage.from(CONT_BUCKET).download(path)
    if (error || !blob) throw new Error(`A continuity picture could not be downloaded (${path}).`)
    files['continuity/' + path] = new Uint8Array(await blob.arrayBuffer()); pictures++
  }
  const makeupPaths = (lookPictures as { path: string }[]).map((p) => p.path)
  for (const [i, path] of makeupPaths.entries()) {
    progress(`Makeup and hair pictures ${i + 1} of ${makeupPaths.length}`)
    const { data: blob, error } = await supabase.storage.from(MAKEUP_BUCKET).download(path)
    if (error || !blob) throw new Error(`A makeup and hair picture could not be downloaded (${path}).`)
    files['makeup-hair/' + path] = new Uint8Array(await blob.arrayBuffer()); pictures++
  }
  const peoplePaths = (people as { picture_path?: string | null }[]).flatMap((p) => (p.picture_path ? [p.picture_path] : []))
  for (const [i, path] of peoplePaths.entries()) {
    progress(`Pictures of people ${i + 1} of ${peoplePaths.length}`)
    const { data: blob, error } = await supabase.storage.from('people').download(path)
    if (error || !blob) throw new Error(`A picture of a person could not be downloaded (${path}).`)
    files['people/' + path] = new Uint8Array(await blob.arrayBuffer()); pictures++
  }
  // project files: included while they fit in the browser's memory; larger sets are listed, not copied
  const fileRows = projectFiles as { name: string; path: string; size: number }[]
  const fileTotal = fileRows.reduce((n, f) => n + f.size, 0)
  let skippedFiles = 0
  if (fileTotal <= 150 * 1048576) {
    for (const [i, f] of fileRows.entries()) {
      progress(`Files ${i + 1} of ${fileRows.length}`)
      const { data: blob, error } = await supabase.storage.from('project-files').download(f.path)
      if (error || !blob) throw new Error(`A file could not be downloaded (${f.name}).`)
      files['files/' + f.path] = new Uint8Array(await blob.arrayBuffer())
    }
  } else {
    skippedFiles = fileRows.length
    files['files/NOT-INCLUDED.txt'] = strToU8(`The project's ${fileRows.length} files together are ${(fileTotal / 1048576).toFixed(0)} MB, too large to copy in the browser. backup.json (project_files) lists them. Download them from the Files page.\n`)
  }
  void skippedFiles
  progress('Packing the file')
  const zip = zipSync(files, { level: 0 })   // pictures are JPEGs already; skipping compression keeps it quick
  return { blob: new Blob([zip as BlobPart], { type: 'application/zip' }), files: Object.keys(files).length, pictures }
}
