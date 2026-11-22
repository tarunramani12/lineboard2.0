import { describe, expect, it } from 'vitest'
import { canDownload, isWriter } from './downloads'
import type { Bundle } from './project'

const bundle = (over: Partial<Bundle> & { role?: string; links?: { team_id: string; is_hod: boolean; can_edit: boolean }[]; levels?: Record<string, Record<string, string>> }): Bundle => {
  const teams = [{ id: 'cam', name: 'Camera', role_tag: 'camera' }, { id: 'act', name: 'Acting', role_tag: 'acting' }]
  const access: unknown[] = []
  for (const [t, secs] of Object.entries(over.levels ?? {})) for (const [section, level] of Object.entries(secs)) access.push({ team_id: t, section, level })
  return { me: { role: over.role ?? 'member' }, teams, access, myLinks: over.links ?? [] } as unknown as Bundle
}

describe('who may download', () => {
  const camera = { cam: { equipment: 'edit', breakdown: 'view', call_sheets: 'view', bible: 'edit', script: 'none', shots: 'none' } }
  it('owner and admins download everything', () => {
    expect(canDownload(bundle({ role: 'owner' }), 'script')).toBe(true)
    expect(canDownload(bundle({ role: 'admin' }), 'cast')).toBe(true)
  })
  it('a person who only reads downloads nothing', () => {
    const b = bundle({ links: [{ team_id: 'cam', is_hod: false, can_edit: false }], levels: camera })
    expect(isWriter(b)).toBe(false)
    for (const k of ['breakdown', 'gear', 'bible'] as const) expect(canDownload(b, k)).toBe(false)
  })
  it('but everyone who can open the call sheets downloads them', () => {
    expect(canDownload(bundle({ links: [{ team_id: 'cam', is_hod: false, can_edit: false }], levels: camera }), 'callsheet')).toBe(true)
    expect(canDownload(bundle({ links: [{ team_id: 'cam', is_hod: false, can_edit: false }], levels: { cam: { call_sheets: 'none' } } }), 'callsheet')).toBe(false)
  })
  it('a writer downloads the breakdown, the call sheets and their own department pages, and nothing else', () => {
    const head = bundle({ links: [{ team_id: 'cam', is_hod: true, can_edit: false }], levels: camera })
    expect(canDownload(head, 'breakdown')).toBe(true)
    expect(canDownload(head, 'callsheet')).toBe(true)
    expect(canDownload(head, 'gear')).toBe(true)
    expect(canDownload(head, 'bible')).toBe(true)
    expect(canDownload(head, 'script')).toBe(false)
    expect(canDownload(head, 'shots')).toBe(false)
    expect(canDownload(head, 'cast')).toBe(false)
  })
  it('a person given Read, Write counts as a writer', () => {
    expect(canDownload(bundle({ links: [{ team_id: 'cam', is_hod: false, can_edit: true }], levels: camera }), 'gear')).toBe(true)
  })
  it('cast download the call sheets and nothing else', () => {
    const cast = bundle({ links: [{ team_id: 'act', is_hod: false, can_edit: false }], levels: { act: { call_sheets: 'view', breakdown: 'view' } } })
    expect(canDownload(cast, 'callsheet')).toBe(true)
    expect(canDownload(cast, 'breakdown')).toBe(false)
    expect(canDownload(cast, 'gear')).toBe(false)
  })
})
