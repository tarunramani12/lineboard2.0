import { describe, expect, it } from 'vitest'
import { scenesText, sceneChoices } from './props'
import type { Scene } from './types'

describe('how a thing\'s scenes read', () => {
  it('says All scenes, a count, or nothing', () => {
    expect(scenesText(true, ['a'])).toBe('All scenes')
    expect(scenesText(false, [])).toBe('')
    expect(scenesText(false, ['a'])).toBe('1 scene')
    expect(scenesText(false, ['a', 'b'])).toBe('2 scenes')
  })
  it('labels scenes by number, or by place when there is no number yet', () => {
    const scenes = [{ id: 'a', display_number: '1', heading: 'INT. KITCHEN - DAY' }, { id: 'b', display_number: null, heading: '' }] as unknown as Scene[]
    expect(sceneChoices(scenes)).toEqual([{ id: 'a', label: '1  INT. KITCHEN - DAY' }, { id: 'b', label: '2  No heading' }])
  })
})
