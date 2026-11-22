import { describe, expect, it } from 'vitest'
import { LINE_KINDS, cycleKind, insertAfter, isChanged, nextKind, pasteLines, removeLine, toElements, toLines, type Line } from './writer'

const mk = (kind: Line['kind'], text: string, id: string): Line => ({ id, kind, text })

describe('writing mode lines', () => {
  it('puts one empty action line at the end to write on', () => {
    const l = toLines([{ kind: 'action', text: 'Maya waits.' }])
    expect(l.map((x) => [x.kind, x.text])).toEqual([['action', 'Maya waits.'], ['action', '']])
    expect(toLines([]).length).toBe(1)
    expect(toLines([{ kind: 'action', text: '' }]).length).toBe(1)
  })
  it('saves only the lines with text, trimmed at the end', () => {
    const l = [mk('character', 'MAYA', 'a'), mk('dialogue', 'Hello.  ', 'b'), mk('action', '   ', 'c'), mk('action', '', 'd')]
    expect(toElements(l)).toEqual([{ kind: 'character', text: 'MAYA' }, { kind: 'dialogue', text: 'Hello.' }])
  })
  it('knows what comes after Enter', () => {
    expect(nextKind('character')).toBe('dialogue')
    expect(nextKind('parenthetical')).toBe('dialogue')
    expect(nextKind('dialogue')).toBe('action')
    expect(nextKind('action')).toBe('action')
    expect(nextKind('transition')).toBe('action')
  })
  it('cycles the kinds both ways', () => {
    expect(cycleKind('action', 1)).toBe('character')
    expect(cycleKind('action', -1)).toBe('transition')
    expect(cycleKind('transition', 1)).toBe('action')
    expect(LINE_KINDS.length).toBe(5)
  })
  it('inserts after a line and removes one, keeping at least one', () => {
    const base = [mk('action', 'one', 'a'), mk('action', 'two', 'b')]
    const ins = insertAfter(base, 'a', 'dialogue', 'x')
    expect(ins.lines.map((x) => x.text)).toEqual(['one', 'x', 'two'])
    const rem = removeLine(ins.lines, ins.id)
    expect(rem.lines.map((x) => x.text)).toEqual(['one', 'two'])
    expect(rem.focus).toBe('a')
    expect(removeLine([mk('action', '', 'z')], 'z').lines.length).toBe(1)
  })
  it('turns a multi line paste into lines and ignores a single line', () => {
    const base = [mk('action', '', 'a')]
    const r = pasteLines(base, 'a', 'MAYA\nHello there.\n\nShe leaves.')
    expect(r?.lines.map((x) => [x.kind, x.text])).toEqual([['character', 'MAYA'], ['dialogue', 'Hello there.'], ['action', 'She leaves.']])
    expect(pasteLines(base, 'a', 'just words')).toBeNull()
  })
  it('sees whether anything changed', () => {
    const start = { elements: [{ kind: 'action' as const, text: 'Maya waits.' }], heading: 'INT. KITCHEN - DAY' }
    const lines = toLines(start.elements)
    expect(isChanged(lines, start.heading, start)).toBe(false)
    lines[0].text = 'Maya waits here.'
    expect(isChanged(lines, start.heading, start)).toBe(true)
    expect(isChanged(toLines(start.elements), 'INT. KITCHEN - NIGHT', start)).toBe(true)
  })
})
