import { describe, expect, it } from 'vitest'
import {
  activeRest, AUTO_CLOSE_MS, estimateMinutes, planStart, splitName, targetSet, dayStatus, DEFAULT_SETTINGS, defaultWeight, elapsedMs, emptySchedule, formatClock, formatDuration, formatKg,
  calendarDays, countsAsTrained, isLive, nextSet, setsSinceStart, parseWeightsInput, previousFor, progress, repChoices, repsLabel, resolveEnd, restAfter, targetLabel, weekdayOf, weekStart, weekSummary,
} from './logic'
import type { FitSchedule, FitSession, FitSet, PlanSnapshot } from './types'

const plan: PlanSnapshot = {
  name: 'Push',
  exercises: [
    { id: 'bench', name: 'Incline Bench', sets: 2, repsMin: 8, repsMax: 10, perSide: false, weightG: 12000, restSec: 120 },
    { id: 'raise', name: 'Lateral Raise', sets: 2, repsMin: 12, repsMax: 15, perSide: false, weightG: null, restSec: 60 },
  ],
}
const T0 = Date.parse('2026-11-23T11:00:00Z')
const iso = (offsetSec: number) => new Date(T0 + offsetSec * 1000).toISOString()
const session = (over: Partial<FitSession> = {}): FitSession => ({ id: 's1', date: '2026-11-23', templateId: 'push', plan, startedAt: iso(0), endedAt: null, ...over })
let seq = 0
const set = (exerciseId: string, setNo: number, at: number, restSec: number | null, over: Partial<FitSet> = {}): FitSet => ({
  id: `x${seq++}`, sessionId: 's1', exerciseId, setNo, reps: 10, weightG: 12000, loggedAt: iso(at), restUntil: restSec === null ? null : iso(at + restSec), ...over,
})

describe('dates and labels', () => {
  it('maps dates to ISO weekdays and Monday week starts regardless of machine timezone', () => {
    expect(weekdayOf('2026-11-23')).toBe(1) // จันทร์
    expect(weekdayOf('2026-11-29')).toBe(7) // อาทิตย์
    expect(weekStart('2026-11-29')).toBe('2026-11-23')
    expect(weekStart('2026-11-23')).toBe('2026-11-23')
    expect(weekStart('2026-12-02')).toBe('2026-11-30')
  })
  it('formats weights, clocks and rep targets', () => {
    expect(formatKg(12000)).toBe('12')
    expect(formatKg(1250)).toBe('1.25')
    expect(formatClock(90)).toBe('1:30')
    expect(formatClock(0.2)).toBe('0:01')
    expect(formatClock(-5)).toBe('0:00')
    expect(formatDuration(42 * 60_000 + 5_000)).toBe('42:05')
    expect(formatDuration(3_725_000)).toBe('1:02:05')
    expect(repsLabel({ repsMin: 8, repsMax: 10, perSide: true })).toBe('8–10 /ข้าง')
    expect(repsLabel({ repsMin: 12, repsMax: 12, perSide: false })).toBe('12')
    expect(targetLabel({ repsMin: 8, repsMax: 10, perSide: true })).toBe('8–10 ครั้ง/ข้าง')
    expect(targetLabel({ repsMin: 15, repsMax: 20, perSide: false })).toBe('15–20 ครั้ง')
    expect(repChoices({ repsMin: 8, repsMax: 10 })).toEqual([6, 7, 8, 9, 10, 11, 12])
    expect(repChoices({ repsMin: 1, repsMax: 2 })).toEqual([1, 2, 3, 4])
  })
})

describe('set flow and rest', () => {
  it('walks sets in plan order and fills gaps first', () => {
    expect(nextSet(plan, [])).toMatchObject({ exercise: { id: 'bench' }, setNo: 1 })
    expect(nextSet(plan, [set('bench', 2, 10, 120)])).toMatchObject({ exercise: { id: 'bench' }, setNo: 1 })
    expect(nextSet(plan, [set('bench', 1, 10, 120), set('bench', 2, 200, 120)])).toMatchObject({ exercise: { id: 'raise' }, setNo: 1 })
    const all = [set('bench', 1, 0, 0), set('bench', 2, 0, 0), set('raise', 1, 0, 0), set('raise', 2, 0, 0)]
    expect(nextSet(plan, all)).toBeNull()
    expect(progress(plan, all)).toEqual({ done: 4, planned: 4 })
    // เซ็ตเกินแผน/ท่าที่ไม่อยู่ในแผน ไม่นับเกินร้อย
    expect(progress(plan, [...all, set('bench', 3, 0, 0), set('ghost', 1, 0, 0)])).toEqual({ done: 4, planned: 4 })
  })
  it('uses exercise rest, then the single transition rest, then the final rest', () => {
    const s1 = [set('bench', 1, 0, null)]
    expect(restAfter(plan, s1, 'bench', DEFAULT_SETTINGS)).toMatchObject({ sec: 120, kind: 'set' })
    const s2 = [...s1, set('bench', 2, 200, null)]
    expect(restAfter(plan, s2, 'bench', DEFAULT_SETTINGS)).toMatchObject({ sec: 120, kind: 'transition', next: { exercise: { id: 'raise' }, setNo: 1 } })
    expect(restAfter(plan, s2, 'bench', { ...DEFAULT_SETTINGS, transitionRestSec: 150 }).sec).toBe(150)
    const all = [...s2, set('raise', 1, 400, null), set('raise', 2, 500, null)]
    expect(restAfter(plan, all, 'raise', DEFAULT_SETTINGS)).toEqual({ sec: 60, kind: 'final', next: null })
  })
  it('reports the running rest of the latest set only', () => {
    const s = session()
    const sets = [set('bench', 1, 0, 120), set('bench', 2, 200, 120)]
    expect(activeRest(s, sets, T0 + 250_000)).toMatchObject({ untilMs: T0 + 320_000, totalSec: 120, set: { setNo: 2 } })
    expect(activeRest(s, sets, T0 + 320_000)).toBeNull()
    expect(activeRest(session({ endedAt: iso(250) }), sets, T0 + 250_000)).toBeNull()
  })
})

describe('session timing (boss rule: start button → end of the final rest)', () => {
  const done = () => [set('bench', 1, 60, 120), set('bench', 2, 240, 120), set('raise', 1, 480, 60), set('raise', 2, 600, 60)]
  it('ends when the rest after the final set runs out, including that rest', () => {
    const s = session()
    expect(resolveEnd(s, done(), T0 + 630_000)).toBeNull()
    expect(resolveEnd(s, done(), T0 + 660_000)).toBe(iso(660))
    expect(elapsedMs({ ...s, endedAt: iso(660) }, T0 + 9_999_999)).toBe(660_000)
  })
  it('ends at the skip moment when the final rest is skipped', () => {
    const sets = done()
    sets[3] = { ...sets[3], restUntil: iso(615) }
    expect(resolveEnd(session(), sets, T0 + 615_000)).toBe(iso(615))
  })
  it('auto-closes after 45 idle minutes at the end of the last rest, not at the time it was noticed', () => {
    const partial = [set('bench', 1, 60, 120)]
    expect(resolveEnd(session(), partial, T0 + 180_000 + AUTO_CLOSE_MS)).toBeNull()
    expect(resolveEnd(session(), partial, T0 + 180_000 + AUTO_CLOSE_MS + 1)).toBe(iso(180))
    expect(resolveEnd(session(), [], T0 + AUTO_CLOSE_MS + 1)).toBe(iso(0))
    expect(resolveEnd(session(), [], T0 + 60_000)).toBeNull()
  })
  it('keeps a manual end and counts live time while training', () => {
    expect(resolveEnd(session({ endedAt: iso(300) }), done(), T0 + 9_999_999)).toBe(iso(300))
    expect(elapsedMs(session(), T0 + 125_000)).toBe(125_000)
  })
})

describe('previous performance and remembered weight', () => {
  const sessions: FitSession[] = [
    session({ id: 'old', date: '2026-11-16' }),
    session({ id: 'older', date: '2026-11-12' }),
    session({ id: 'today', date: '2026-11-23' }),
  ]
  const all: FitSet[] = [
    set('bench', 2, 0, 0, { sessionId: 'old', reps: 9, weightG: 12000 }),
    set('bench', 1, 0, 0, { sessionId: 'old', reps: 10, weightG: 12000 }),
    set('bench', 3, 0, 0, { sessionId: 'old', reps: 12, weightG: 8000 }),
    set('bench', 1, 0, 0, { sessionId: 'older', reps: 8, weightG: 8000 }),
    set('raise', 1, 0, 0, { sessionId: 'older', reps: 15, weightG: 4000 }),
    set('bench', 1, 0, 0, { sessionId: 'today', reps: 10, weightG: 16000 }),
  ]
  it('shows the latest earlier session that has the exercise, set by set', () => {
    expect(previousFor('bench', sessions, all, '2026-11-23').map((s) => [s.setNo, s.reps, s.weightG])).toEqual([[1, 10, 12000], [2, 9, 12000], [3, 12, 8000]])
    expect(previousFor('raise', sessions, all, '2026-11-23').map((s) => s.weightG)).toEqual([4000])
    expect(previousFor('raise', sessions, all, '2026-11-12')).toEqual([])
  })
  it('carries today’s changed weight forward before falling back to last time or the plan', () => {
    const bench = plan.exercises[0]
    const prev = previousFor('bench', sessions, all, '2026-11-23')
    const today = all.filter((s) => s.sessionId === 'today')
    expect(defaultWeight(bench, 2, today, prev)).toBe(16000)
    expect(defaultWeight(bench, 1, [], prev)).toBe(12000)
    expect(defaultWeight(bench, 3, [], prev)).toBe(8000)
    expect(defaultWeight(bench, 4, [], prev)).toBe(12000)
    expect(defaultWeight(bench, 1, [], [])).toBe(12000)
    expect(defaultWeight(plan.exercises[1], 1, [], [])).toBeNull()
  })
})

describe('history status', () => {
  const SINCE = '2026-11-01'
  it('does not count days before the plan existed as missed', () => {
    const since = planStart([{ createdAt: '2026-11-20T10:00:00Z' }], [])
    expect(since).toBe('2026-11-20')
    expect(planStart([{ createdAt: '2026-11-19T18:30:00Z' }], [])).toBe('2026-11-20') // 01:30 เวลาไทย
    expect(planStart([{ createdAt: '2026-11-20T10:00:00Z' }], [{ date: '2026-11-10' }])).toBe('2026-11-10')
    expect(planStart([], [])).toBeNull()
    expect(dayStatus('2026-11-19', '2026-11-25', week, undefined, [], since).kind).toBe('none')
    expect(dayStatus('2026-11-20', '2026-11-25', { ...week, 5: 'pull' }, undefined, [], since).kind).toBe('missed')
    expect(dayStatus('2026-11-19', '2026-11-25', week, undefined, [], null).kind).toBe('none')
  })
  const week: FitSchedule = { ...emptySchedule(), 1: 'push', 2: 'pull', 4: 'push', 5: 'pull', 6: 'leg' }
  const fullSets = [set('bench', 1, 0, 0), set('bench', 2, 0, 0), set('raise', 1, 0, 0), set('raise', 2, 0, 0)]
  it('marks full, partial, missed, rest, today and upcoming days', () => {
    const today = '2026-11-25' // พุธ (วันพัก)
    expect(dayStatus('2026-11-23', today, week, session(), fullSets)).toEqual({ kind: 'full', scheduledTemplateId: 'push', swapped: false })
    expect(dayStatus('2026-11-23', today, week, session(), fullSets.slice(0, 3)).kind).toBe('partial')
    expect(dayStatus('2026-11-24', today, week, undefined, [], SINCE).kind).toBe('missed')
    expect(dayStatus('2026-11-25', today, week, undefined, [], SINCE).kind).toBe('rest')
    expect(dayStatus('2026-11-26', today, week, undefined, [], SINCE).kind).toBe('upcoming')
    expect(dayStatus('2026-11-29', today, week, undefined, [], SINCE).kind).toBe('rest')
    expect(dayStatus('2026-11-26', '2026-11-26', week, undefined, [], SINCE).kind).toBe('today')
  })
  it('flags a swapped or make-up workout without moving the weekly schedule', () => {
    const makeUp = session({ date: '2026-11-25', templateId: 'pull' })
    expect(dayStatus('2026-11-25', '2026-11-25', week, makeUp, fullSets)).toEqual({ kind: 'full', scheduledTemplateId: null, swapped: true })
    expect(dayStatus('2026-11-24', '2026-11-25', week, session({ date: '2026-11-24', templateId: 'leg' }), fullSets.slice(0, 1))).toMatchObject({ kind: 'partial', swapped: true })
  })
  it('treats a started-but-empty workout as missed once the day is over', () => {
    expect(dayStatus('2026-11-23', '2026-11-23', week, session(), []).kind).toBe('today')
    expect(dayStatus('2026-11-23', '2026-11-24', week, session(), []).kind).toBe('missed')
    expect(dayStatus('2026-11-23', '2026-11-23', week, session({ endedAt: iso(10) }), []).kind).toBe('missed')
  })
  it('summarises the Monday–Sunday week', () => {
    const sessions = [session({ id: 'a', date: '2026-11-23' }), session({ id: 'b', date: '2026-11-24' }), session({ id: 'c', date: '2026-11-16' })]
    const sets = [...fullSets.map((s) => ({ ...s, sessionId: 'a' })), { ...fullSets[0], sessionId: 'b' }, { ...fullSets[0], sessionId: 'c' }]
    expect(weekSummary('2026-11-26', week, sessions, sets, SINCE)).toMatchObject({ start: '2026-11-23', plannedDays: 5, trainedDays: 2, setsDone: 5, setsPlanned: 8 })
    // สัปดาห์แรกของแผน (เริ่มศุกร์) นับเฉพาะวันฝึกตั้งแต่วันเริ่ม: ศ Pull + ส Leg
    expect(weekSummary('2026-11-27', week, [], [], '2026-11-27').plannedDays).toBe(2)
  })
})

describe('input cleaning', () => {
  it('parses the dumbbell list into sorted unique grams and rejects junk', () => {
    expect(parseWeightsInput('2, 4 8,12,16,20')).toEqual({ ok: true, value: [2000, 4000, 8000, 12000, 16000, 20000] })
    expect(parseWeightsInput('12, 2.5, 12')).toEqual({ ok: true, value: [2500, 12000] })
    expect(parseWeightsInput('').ok).toBe(false)
    expect(parseWeightsInput('0').ok).toBe(false)
    expect(parseWeightsInput('abc').ok).toBe(false)
    expect(parseWeightsInput('600').ok).toBe(false)
    expect(parseWeightsInput(Array.from({ length: 21 }, (_, i) => i + 1).join(',')).ok).toBe(false)
  })
})

describe('workout screen helpers', () => {
  it('follows the plan order unless another exercise is picked, and falls back when that one is done', () => {
    expect(targetSet(plan, [], null)).toMatchObject({ exercise: { id: 'bench' }, setNo: 1 })
    expect(targetSet(plan, [], 'raise')).toMatchObject({ exercise: { id: 'raise' }, setNo: 1 })
    const raiseDone = [set('raise', 1, 0, 0), set('raise', 2, 0, 0)]
    expect(targetSet(plan, raiseDone, 'raise')).toMatchObject({ exercise: { id: 'bench' }, setNo: 1 })
    expect(targetSet(plan, [], 'ghost')).toMatchObject({ exercise: { id: 'bench' } })
  })
  it('estimates the workout length including the final rest', () => {
    // bench: 2×45 + 1×120 = 210 · เปลี่ยนท่า 120 · raise: 2×45 + 1×60 = 150 · พักสุดท้าย 60 → 540 วิ = 9 นาที
    expect(estimateMinutes(plan.exercises, 120)).toBe(9)
    expect(estimateMinutes([], 120)).toBe(0)
  })
})

describe('exercise names', () => {
  it('splits the Thai muscle label out of the English name', () => {
    expect(splitName('One-Arm Dumbbell Row (ปีกหลัง)')).toEqual({ main: 'One-Arm Dumbbell Row', sub: 'ปีกหลัง' })
    expect(splitName('Goblet Squat')).toEqual({ main: 'Goblet Squat', sub: null })
    expect(splitName('  RDL  ')).toEqual({ main: 'RDL', sub: null })
    expect(splitName('Row (a) (b)')).toEqual({ main: 'Row (a)', sub: 'b' })
    expect(splitName('(ปีกหลัง)')).toEqual({ main: '(ปีกหลัง)', sub: null })
  })
})

describe('calendarDays (Sunday-first like the money calendar)', () => {
  it('starts on the Sunday on/before the 1st and ends on the Saturday on/after the last day', () => {
    const nov = calendarDays('2026-11') // 1 พ.ย. 2026 = อาทิตย์ · 30 พ.ย. = จันทร์
    expect(nov[0]).toBe('2026-11-01')
    expect(nov.at(-1)).toBe('2026-12-05')
    expect(nov).toHaveLength(35)
    const dec = calendarDays('2026-12') // 1 ธ.ค. = อังคาร · 31 ธ.ค. = พฤหัส
    expect(dec[0]).toBe('2026-11-29')
    expect(dec.at(-1)).toBe('2027-01-02')
    expect(dec.length % 7).toBe(0)
  })
  it('puts every Sunday in the first column and Monday (Push day) in the second', () => {
    const days = calendarDays('2027-02')
    days.forEach((d, i) => expect(weekdayOf(d)).toBe(i % 7 === 0 ? 7 : i % 7))
  })
  it('does not move the training week: the week summary still runs Monday–Sunday', () => {
    expect(weekStart('2026-11-29')).toBe('2026-11-23') // อาทิตย์ยังเป็นวันสุดท้ายของสัปดาห์ฝึก
  })
})

describe('hand-logged exercises without starting the timer (boss 29 Nov)', () => {
  const quick = (over: Partial<FitSession> = {}) => session({ startedAt: null, ...over })
  it('never auto-closes, shows no time and no rest, and is not live', () => {
    const sets = [set('bench', 1, 0, null), set('bench', 2, 10, null)]
    expect(resolveEnd(quick(), sets, T0 + 10 * AUTO_CLOSE_MS)).toBeNull()
    expect(elapsedMs(quick(), T0 + 9_999_999)).toBe(0)
    expect(elapsedMs(quick({ endedAt: iso(30) }), T0 + 9_999_999)).toBe(0)
    expect(activeRest(quick(), sets, T0 + 5_000)).toBeNull()
    expect(isLive(quick())).toBe(false)
    expect(isLive(session())).toBe(true)
    expect(isLive(session({ endedAt: iso(9) }))).toBe(false)
    expect(isLive(null)).toBe(false)
  })
  it('counts as trained only once started, or once every set is logged (endedAt set)', () => {
    expect(countsAsTrained(quick())).toBe(false)
    expect(countsAsTrained(quick({ endedAt: iso(60) }))).toBe(true)
    expect(countsAsTrained(session())).toBe(true)
  })
  it('starting later does not auto-close at once because of the morning sets, and skips them', () => {
    // บันทึกเองตอนเช้า bench ครบ 2 เซ็ต · กดเริ่มฝึกตอนเย็น (อีก 8 ชม.)
    const morning = [set('bench', 1, 0, null), set('bench', 2, 60, null)]
    const startedAt = iso(8 * 3600)
    const s = session({ startedAt })
    expect(resolveEnd(s, morning, T0 + 8 * 3600_000 + 60_000)).toBeNull()
    expect(resolveEnd(s, morning, T0 + 8 * 3600_000 + AUTO_CLOSE_MS + 1)).toBe(startedAt)
    expect(nextSet(plan, morning)).toMatchObject({ exercise: { id: 'raise' }, setNo: 1 })
    expect(setsSinceStart(s, morning)).toEqual([])
    const evening = set('raise', 1, 8 * 3600 + 30, 60)
    expect(setsSinceStart(s, [...morning, evening])).toEqual([evening])
    expect(elapsedMs(s, T0 + 8 * 3600_000 + 120_000)).toBe(120_000)
  })
})
