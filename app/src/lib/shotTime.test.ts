import { describe, expect, it } from 'vitest'
import { parseMinutes, timeText } from './shots'

describe('time to shoot', () => {
  it('reads what people type', () => {
    expect(parseMinutes('45')).toBe(45)
    expect(parseMinutes('45 min')).toBe(45)
    expect(parseMinutes('1 h')).toBe(60)
    expect(parseMinutes('1h 30')).toBe(90)
    expect(parseMinutes('1 h 15 min')).toBe(75)
    expect(parseMinutes('1.5 hours')).toBe(90)
    expect(parseMinutes('1,5 h')).toBe(90)
    expect(parseMinutes('1:30')).toBe(90)
    expect(parseMinutes('soon')).toBeNull()
    expect(parseMinutes('')).toBeNull()
    expect(parseMinutes('99 h')).toBe(1440)
  })
  it('writes minutes as words', () => {
    expect(timeText(null)).toBe('')
    expect(timeText(0)).toBe('0 min')
    expect(timeText(45)).toBe('45 min')
    expect(timeText(60)).toBe('1 h')
    expect(timeText(90)).toBe('1 h 30 min')
  })
  it('round trips', () => { for (const m of [5, 45, 60, 75, 180]) expect(parseMinutes(timeText(m))).toBe(m) })
})
