import { describe, expect, it } from 'vitest'
import { parseHidden, setShown } from './navPrefs'

describe('navigation choices', () => {
  it('reads nothing as all pages shown', () => {
    expect(parseHidden(null)).toEqual([])
    expect(parseHidden('')).toEqual([])
    expect(parseHidden('not json')).toEqual([])
    expect(parseHidden('{"a":1}')).toEqual([])
  })
  it('keeps only page names and never hides Export and settings', () => {
    expect(parseHidden('["props","equipment",3,"export","props"]')).toEqual(['props', 'equipment'])
  })
  it('hides and shows a page', () => {
    expect(setShown([], 'props', false)).toEqual(['props'])
    expect(setShown(['props'], 'props', false)).toEqual(['props'])
    expect(setShown(['props', 'cast'], 'props', true)).toEqual(['cast'])
  })
  it('refuses to hide Export and settings', () => {
    expect(setShown(['props'], 'export', false)).toEqual(['props'])
    expect(setShown(['export'], 'export', false)).toEqual([])
  })
})
