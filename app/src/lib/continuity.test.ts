import { describe, expect, it } from 'vitest'
import { canEditEntryFor, defaultEntryTeam, entriesForScene, teamName, teamsIEditContinuity, type ContEntry, type ContinuityData } from './continuity'
import { sceneContext } from './sceneContext'
import type { Bundle } from './project'
import type { Team } from './types'

const entry = (id: string, team_id: string, over: Partial<ContEntry> = {}): ContEntry => ({
  id, project_id: 'p', team_id, title: '', notes: '', all_scenes: false, created_at: '2026-11-22T10:00:00Z', updated_at: '', ...over,
})
const data = (entries: ContEntry[], scenes: Record<string, string[]>): ContinuityData => ({ entries, scenes: new Map(Object.entries(scenes)), images: new Map() })
const cam = entry('e1', 'cam', { title: 'Lens flare' }), hair = entry('e2', 'mh'), every = entry('e3', 'art', { all_scenes: true })
const d = data([cam, hair, every], { e1: ['s1', 's2'], e2: ['s2'] })

describe('continuity for a scene', () => {
  it('picks the entries ticked for the scene and every All scenes entry, from any department', () => {
    expect(entriesForScene(d, 's1').map((e) => e.id)).toEqual(['e1', 'e3'])
    expect(entriesForScene(d, 's2').map((e) => e.id)).toEqual(['e1', 'e2', 'e3'])
    expect(entriesForScene(d, 's9').map((e) => e.id)).toEqual(['e3'])
  })
  it('is part of the shot context, and empty when the viewer cannot read Continuity', () => {
    const base = { sceneId: 's2', shot: { id: 'sh', scene_id: 's2', position: 1 } }
    expect(sceneContext({ ...base, continuity: d }).continuity.map((e) => e.id)).toEqual(['e1', 'e2', 'e3'])
    expect(sceneContext(base).continuity).toEqual([])
  })
})

describe('who edits continuity', () => {
  const teams = [{ id: 'cam', name: 'Camera' }, { id: 'mh', name: 'Makeup and hair' }] as Team[]
  const bundle = (role: string, links: { team_id: string; is_hod: boolean; can_edit: boolean }[], level = 'edit') =>
    ({ me: { role }, teams, access: teams.map((t) => ({ team_id: t.id, section: 'continuity', level })), myLinks: links } as unknown as Bundle)
  it('a head or a Read, Write person edits their own department\'s entries only', () => {
    const b = bundle('member', [{ team_id: 'cam', is_hod: true, can_edit: false }])
    expect(canEditEntryFor(b, 'cam')).toBe(true)
    expect(canEditEntryFor(b, 'mh')).toBe(false)
    expect(canEditEntryFor(bundle('member', [{ team_id: 'cam', is_hod: false, can_edit: true }]), 'cam')).toBe(true)
  })
  it('a plain member, or a team set to view, edits nothing', () => {
    expect(canEditEntryFor(bundle('member', [{ team_id: 'cam', is_hod: false, can_edit: false }]), 'cam')).toBe(false)
    expect(canEditEntryFor(bundle('member', [{ team_id: 'cam', is_hod: true, can_edit: false }], 'view'), 'cam')).toBe(false)
  })
  it('owner and admins edit every entry and may tag any department', () => {
    expect(canEditEntryFor(bundle('owner', []), 'mh')).toBe(true)
    expect(teamsIEditContinuity(bundle('admin', [])).map((t) => t.id)).toEqual(['cam', 'mh'])
  })
  it('names a department and starts a new entry with the first one the person edits for', () => {
    expect(teamName(teams, 'mh')).toBe('Makeup and hair')
    expect(teamName(teams, 'gone')).toBe('Department')
    expect(defaultEntryTeam(teams)).toBe('cam')
    expect(defaultEntryTeam([])).toBe('')
  })
})
