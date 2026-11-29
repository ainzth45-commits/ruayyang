// กติกาที่เจ้านายเคาะ (20 พ.ย. 2026): ตัวเลขบนไอคอน = วันฝึกตามแผนที่ยังไม่ได้ฝึก นับตั้งแต่ครั้งล่าสุดที่ฝึก
// ฝึก = กดเริ่มฝึก หรือบันทึกเองครบทุกท่า (29 พ.ย.)
// วันฝึกจะเริ่มนับตอน 07:00 (เดิม 17:00 · เจ้านายเปลี่ยน 29 พ.ย.) · กดเริ่มฝึก (รวมชดเชยวันพัก) = หายหมด · วันพักไม่มีแจ้งเตือน ตัวเลขค้างไว้
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { bangkokNow, BADGE_CAP, pendingCount, reminderMessage, shouldNotify, type ReminderState } from './reminder'

// แผนเจ้านาย: จ Push · อ Pull · พ พัก · พฤ Push · ศ Pull · ส Leg · อา พัก
const week = { 1: 'push', 2: 'pull', 3: null, 4: 'push', 5: 'pull', 6: 'leg', 7: null }
// ค่าเริ่มต้น: แผนเริ่มจันทร์ 23 พ.ย. · กรณี "ค้าง" สมมติว่าฝึกครั้งล่าสุดเสาร์ 21 พ.ย. (แผนเริ่มก่อนนั้น)
const at = (today: string, hhmm: string, sessionDates: string[] = [], planStart: string | null = '2026-11-23'): ReminderState => {
  const [h, m] = hhmm.split(':').map(Number)
  return { today, minutes: h * 60 + m, schedule: week, sessionDates, planStart }
}

describe('pendingCount — the boss table', () => {
  it('Monday 07:00 with nothing done shows 1', () => {
    expect(pendingCount(at('2026-11-23', '07:00'))).toBe(1)
  })
  it('starting a workout clears it', () => {
    expect(pendingCount(at('2026-11-23', '07:05', ['2026-11-23']))).toBe(0)
  })
  it('missed Monday → Tuesday 07:00 shows 2', () => {
    expect(pendingCount(at('2026-11-24', '07:00', ['2026-11-21'], '2026-11-20'))).toBe(2)
  })
  it('Wednesday is a rest day: no new count, stays at 2', () => {
    expect(pendingCount(at('2026-11-25', '20:00', ['2026-11-21'], '2026-11-20'))).toBe(2)
  })
  it('Thursday 07:00 still not trained shows 3', () => {
    expect(pendingCount(at('2026-11-26', '07:00', ['2026-11-21'], '2026-11-20'))).toBe(3)
  })
  it('a make-up workout on a rest day clears everything', () => {
    expect(pendingCount(at('2026-11-25', '20:00', ['2026-11-25']))).toBe(0)
    expect(pendingCount(at('2026-11-26', '07:00', ['2026-11-25']))).toBe(1)
  })
})

describe('pendingCount — edges', () => {
  it('does not count today before 07:00 (afternoon counts now)', () => {
    expect(pendingCount(at('2026-11-23', '12:00'))).toBe(1)
    expect(pendingCount(at('2026-11-23', '06:59'))).toBe(0)
    expect(pendingCount(at('2026-11-24', '06:30', ['2026-11-21'], '2026-11-20'))).toBe(1) // จันทร์ค้าง วันนี้ยังไม่ถึง 07:00
  })
  it('ignores days before the plan existed and handles no plan', () => {
    expect(pendingCount(at('2026-11-23', '07:00', [], '2026-11-23'))).toBe(1)
    expect(pendingCount(at('2026-11-23', '07:00', [], null))).toBe(0)
    expect(pendingCount({ ...at('2026-11-23', '07:00'), schedule: {} })).toBe(0)
  })
  it('uses the latest session even if dates are unsorted, and caps the number', () => {
    expect(pendingCount(at('2026-11-24', '07:00', ['2026-11-23', '2026-11-21'], '2026-11-20'))).toBe(1)
    expect(pendingCount(at('2028-11-20', '07:00', [], '2026-11-23'))).toBe(BADGE_CAP)
  })
})

describe('shouldNotify', () => {
  it('only on a training day, from 07:00, when today has not started', () => {
    expect(shouldNotify(at('2026-11-23', '07:00'))).toBe(true)
    expect(shouldNotify(at('2026-11-23', '06:00'))).toBe(false)
    expect(shouldNotify(at('2026-11-23', '07:00', ['2026-11-23']))).toBe(false)
    expect(shouldNotify(at('2026-11-25', '07:00'))).toBe(false) // วันพัก
    expect(shouldNotify(at('2026-11-23', '07:00', [], null))).toBe(false)
    expect(shouldNotify(at('2026-11-23', '07:00', [], '2026-11-24'))).toBe(false) // แผนยังไม่เริ่ม
  })
})

describe('reminderMessage', () => {
  it('names today’s template and mentions days still owed', () => {
    expect(reminderMessage({ templateName: 'Push', exerciseCount: 4, pending: 1 })).toEqual({ title: 'ฟิตยัง? วันนี้ Push', body: '4 ท่า · กดเริ่มฝึกได้เลย' })
    expect(reminderMessage({ templateName: 'Pull', exerciseCount: 4, pending: 3 }).body).toBe('4 ท่า · ค้างฝึกอีก 2 วัน')
  })
})

describe('bangkokNow', () => {
  it('converts to Thai date and minutes regardless of machine timezone', () => {
    expect(bangkokNow(new Date('2026-11-23T10:00:00Z'))).toEqual({ today: '2026-11-23', minutes: 17 * 60 })
    expect(bangkokNow(new Date('2026-11-23T17:30:00Z'))).toEqual({ today: '2026-11-24', minutes: 30 })
  })
})

describe('shared copy for the Edge Function', () => {
  it('is byte-identical to src/fit/reminder.ts', () => {
    const a = readFileSync(new URL('./reminder.ts', import.meta.url), 'utf8')
    const b = readFileSync(new URL('../../supabase/functions/_shared/reminder.ts', import.meta.url), 'utf8')
    expect(b).toBe(a)
  })
})
