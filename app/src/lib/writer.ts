import { parseFountain, type Element, type ElementKind } from './fountain'

/**
 * The lines of a scene in writing mode. Each line is one screenplay element of a chosen kind. The scene heading is separate
 * (it lives on the scene record). The kinds are the ones this script format uses.
 */
export interface Line { id: string; kind: ElementKind; text: string }

export const LINE_KINDS: ElementKind[] = ['action', 'character', 'dialogue', 'parenthetical', 'transition']
export const KIND_LETTER: Record<ElementKind, string> = { action: 'A', character: 'C', dialogue: 'D', parenthetical: 'P', transition: 'T' }

let counter = 0
export const newLineId = () => `l${++counter}`

/** Lines for the editor from saved elements, with one empty action line at the end to write on. */
export function toLines(elements: Element[]): Line[] {
  const lines = elements.map((e) => ({ id: newLineId(), kind: e.kind, text: e.text }))
  if (!lines.length || lines[lines.length - 1].text.trim() !== '') lines.push({ id: newLineId(), kind: 'action', text: '' })
  return lines
}

/** What is saved: empty lines are dropped and trailing spaces trimmed. */
export function toElements(lines: Line[]): Element[] {
  return lines.filter((l) => l.text.trim() !== '').map((l) => ({ kind: l.kind, text: l.text.replace(/\s+$/, '') }))
}

/** The kind of the line made by pressing Enter at the end of a line: a name leads to speech, speech leads back to action. */
export function nextKind(kind: ElementKind): ElementKind {
  return kind === 'character' || kind === 'parenthetical' ? 'dialogue' : 'action'
}

/** Tab and Shift+Tab: step through the kinds. */
export function cycleKind(kind: ElementKind, dir: 1 | -1): ElementKind {
  const i = LINE_KINDS.indexOf(kind)
  return LINE_KINDS[(i + dir + LINE_KINDS.length) % LINE_KINDS.length]
}

export function insertAfter(lines: Line[], id: string, kind: ElementKind, text = ''): { lines: Line[]; id: string } {
  const at = lines.findIndex((l) => l.id === id)
  const made: Line = { id: newLineId(), kind, text }
  const next = [...lines]
  next.splice(at < 0 ? next.length : at + 1, 0, made)
  return { lines: next, id: made.id }
}

/** Remove a line (never the last one). Returns the line to put the cursor on. */
export function removeLine(lines: Line[], id: string): { lines: Line[]; focus: string | null } {
  if (lines.length <= 1) return { lines, focus: null }
  const at = lines.findIndex((l) => l.id === id)
  if (at < 0) return { lines, focus: null }
  const next = lines.filter((l) => l.id !== id)
  return { lines: next, focus: (next[at - 1] ?? next[0]).id }
}

/** Pasted text with line breaks becomes lines, read as Fountain. It replaces the current line when that is empty. */
export function pasteLines(lines: Line[], id: string, text: string): { lines: Line[]; focus: string } | null {
  const parsed = parseFountain(text)
  if (parsed.length === 0 || (parsed.length === 1 && !text.includes('\n'))) return null
  const at = lines.findIndex((l) => l.id === id)
  if (at < 0) return null
  const made: Line[] = parsed.map((e) => ({ id: newLineId(), kind: e.kind, text: e.text }))
  const replace = lines[at].text.trim() === ''
  const next = [...lines]
  next.splice(replace ? at : at + 1, replace ? 1 : 0, ...made)
  return { lines: next, focus: made[made.length - 1].id }
}

/** Has anything changed since the scene was opened? */
export function isChanged(lines: Line[], heading: string, start: { elements: Element[]; heading: string }): boolean {
  return heading !== start.heading || JSON.stringify(toElements(lines)) !== JSON.stringify(start.elements.map((e) => ({ kind: e.kind, text: e.text })))
}
