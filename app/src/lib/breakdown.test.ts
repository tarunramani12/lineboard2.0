import { describe, expect, it } from 'vitest'
import { detectCast, hasBreakdownText, type BScene } from './breakdown'
import type { Element } from './fountain'
import { castNamesForScene, type CrewRow } from './castcrew'

describe('breakdown helpers', () => {
  it('finds each speaking character once, with extensions removed', () => {
    const els = [{ kind: 'character', text: 'ANNA (V.O.)' }, { kind: 'dialogue', text: 'Hi' }, { kind: 'character', text: 'Anna' }, { kind: 'character', text: 'BEN' }] as unknown as Element[]
    expect(detectCast(els)).toEqual(['Anna', 'Ben'])
  })
  it('knows whether anything was written on the sheet', () => {
    const blank = { scene_id: 's', synopsis: '', notes: '', props_text: ' ' } as unknown as BScene
    expect(hasBreakdownText(new Map([['s', blank]]))).toBe(false)
    expect(hasBreakdownText(new Map([['s', { ...blank, wardrobe: 'Red coat' }]]))).toBe(true)
  })
  it('lists the cast of a scene from the people and their scenes, All scenes included', () => {
    const rows = [
      { id: 'a', kind: 'cast', character: 'Maya', name: 'Actor A' }, { id: 'b', kind: 'cast', character: '', name: 'Ravi' },
      { id: 'c', kind: 'cast', character: 'Zed', name: 'Z', all_scenes: true }, { id: 'd', kind: 'crew', character: '', name: 'Gaffer' },
    ] as unknown as CrewRow[]
    const scenes = new Map([['a', ['s1']], ['b', ['s2']], ['d', ['s1']]])
    expect(castNamesForScene(rows, scenes, 's1')).toEqual(['Maya', 'Zed'])
    expect(castNamesForScene(rows, scenes, 's2')).toEqual(['Ravi', 'Zed'])
  })
})
