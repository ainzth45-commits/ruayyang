// ฝั่งหน้าเว็บของแจ้งเตือน: ถอดคีย์ VAPID · ตั้ง/ล้างตัวเลขบนไอคอนแบบไม่พัง · ตัวเลขที่ FitContext/App ใช้จริง
import { afterEach, describe, expect, it, vi } from 'vitest'
import { badgeCount, syncBadge, urlBase64ToUint8Array } from './push'
import { VAPID_PUBLIC_KEY } from './pushConfig'
import { emptySchedule } from './logic'

afterEach(() => vi.unstubAllGlobals())

describe('urlBase64ToUint8Array', () => {
  it('decodes the app VAPID public key to a 65-byte uncompressed P-256 point', () => {
    const k = urlBase64ToUint8Array(VAPID_PUBLIC_KEY)
    expect(k).toHaveLength(65)
    expect(k[0]).toBe(0x04)
  })
  it('handles url-safe characters and missing padding', () => {
    expect([...urlBase64ToUint8Array('AQ')]).toEqual([1])
    expect([...urlBase64ToUint8Array('AQI')]).toEqual([1, 2])
    expect([...urlBase64ToUint8Array('-_8')]).toEqual([0xfb, 0xff])
  })
})

describe('syncBadge', () => {
  it('sets the number, or clears it at zero', async () => {
    const setAppBadge = vi.fn(async () => {})
    const clearAppBadge = vi.fn(async () => {})
    vi.stubGlobal('navigator', { setAppBadge, clearAppBadge })
    await syncBadge(3)
    await syncBadge(0)
    expect(setAppBadge).toHaveBeenCalledWith(3)
    expect(clearAppBadge).toHaveBeenCalledTimes(1)
  })
  it('never throws when the device has no badge API or refuses it', async () => {
    vi.stubGlobal('navigator', {})
    await expect(syncBadge(2)).resolves.toBeUndefined()
    vi.stubGlobal('navigator', { setAppBadge: async () => { throw new Error('NotAllowedError') }, clearAppBadge: async () => { throw new Error('x') } })
    await expect(syncBadge(2)).resolves.toBeUndefined()
    await expect(syncBadge(0)).resolves.toBeUndefined()
  })
})

describe('badgeCount (used by FitContext and App)', () => {
  const week = { ...emptySchedule(), 1: 'push', 2: 'pull', 4: 'push', 5: 'pull', 6: 'leg' }
  const templates = [{ createdAt: '2026-11-21T00:00:00+07:00' }]
  const started = (date: string) => ({ date, startedAt: `${date}T18:00:00+07:00`, endedAt: null })
  it('is 0 once today has a started workout', () => {
    expect(badgeCount(templates, week, [started('2026-11-23')], new Date('2026-11-23T11:00:00Z'))).toBe(0)
  })
  it('counts Monday and Tuesday after 07:00 on Tuesday when neither was started', () => {
    expect(badgeCount(templates, week, [started('2026-11-21')], new Date('2026-11-24T00:30:00Z'))).toBe(2)
  })
  it('counts only Saturday at its own 07:00 for a plan that starts that day', () => {
    expect(badgeCount(templates, week, [], new Date('2026-11-21T00:00:00Z'))).toBe(1)
    expect(badgeCount(templates, week, [], new Date('2026-11-20T23:59:00Z'))).toBe(0)
  })
  it('a partly hand-logged day (no timer, not complete) keeps the badge; a complete one clears it', () => {
    const now = new Date('2026-11-23T12:00:00Z') // จันทร์ 19:00
    expect(badgeCount(templates, week, [{ date: '2026-11-23', startedAt: null, endedAt: null }], now)).toBe(2) // เสาร์ 21 (Leg) + จันทร์ 23
    expect(badgeCount(templates, week, [{ date: '2026-11-23', startedAt: null, endedAt: '2026-11-23T12:00:00Z' }], now)).toBe(0)
  })
})
