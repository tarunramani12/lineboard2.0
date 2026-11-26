import { beforeEach, describe, expect, it, vi } from 'vitest'

async function load(touchPoints: number, shortSide: number) {
  vi.resetModules()
  const mem = new Map<string, string>()
  vi.stubGlobal('localStorage', { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v) } })
  vi.stubGlobal('navigator', { maxTouchPoints: touchPoints })
  vi.stubGlobal('screen', { width: shortSide, height: shortSide * 2 })
  return import('./penMode')
}
beforeEach(() => { vi.unstubAllGlobals() })

describe('who may draw', () => {
  it('a tablet ignores a finger but accepts the pen and the mouse', async () => {
    const m = await load(5, 820)
    expect(m.drawAllowed({ pointerType: 'touch' })).toBe(false)
    expect(m.drawAllowed({ pointerType: 'pen' })).toBe(true)
    expect(m.drawAllowed({ pointerType: 'mouse' })).toBe(true)
  })
  it('a phone lets a finger draw until a pen is seen', async () => {
    const m = await load(5, 390)
    expect(m.drawAllowed({ pointerType: 'touch' })).toBe(true)
    expect(m.drawAllowed({ pointerType: 'pen' })).toBe(true)
    expect(m.drawAllowed({ pointerType: 'touch' })).toBe(false)   // a pen has been seen: palms are ignored from now on
  })
  it('the switch wins over the device', async () => {
    const m = await load(5, 820)
    m.setDrawInput('finger')
    expect(m.drawAllowed({ pointerType: 'touch' })).toBe(true)
    m.setDrawInput('pen')
    expect(m.drawAllowed({ pointerType: 'touch' })).toBe(false)
  })
  it('a pen seen later does not override a chosen mode', async () => {
    const m = await load(5, 390)
    m.setDrawInput('finger')
    m.drawAllowed({ pointerType: 'pen' })
    expect(m.drawAllowed({ pointerType: 'touch' })).toBe(true)
  })
})
