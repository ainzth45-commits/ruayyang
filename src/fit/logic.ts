// ตรรกะโหมดฟิตแบบ pure function (ไม่มี I/O) — ทดสอบได้ทั้งหมดใน logic.test.ts
import { addDays, bangkokToday, daysInMonth } from '../domain/month'
import type { DateKey, MonthKey } from '../domain/types'
import { WEEKDAYS, type FitExercise, type FitSchedule, type FitSession, type FitSet, type FitSettings, type FitTemplate, type Grams, type PlannedExercise, type PlanSnapshot, type Weekday } from './types'

/** ลืมกดจบ: ไม่มีเซ็ตใหม่เกินเวลานี้ ระบบถือว่าจบการฝึก */
export const AUTO_CLOSE_MS = 45 * 60_000
export const MAX_WEIGHT_G = 500_000
export const DEFAULT_SETTINGS: FitSettings = { transitionRestSec: 120, weightsG: [2000, 4000, 8000, 12000, 16000, 20000] }
export const emptySchedule = (): FitSchedule => ({ 1: null, 2: null, 3: null, 4: null, 5: null, 6: null, 7: null })

const ms = (iso: string) => Date.parse(iso)

/** วันในสัปดาห์แบบ ISO จาก DateKey (ไม่ขึ้นกับ timezone เครื่อง) */
export function weekdayOf(date: DateKey): Weekday {
  const [y, m, d] = date.split('-').map(Number)
  const js = new Date(Date.UTC(y, m - 1, d)).getUTCDay() // 0 = อาทิตย์
  return (js === 0 ? 7 : js) as Weekday
}

/**
 * ช่องวันของปฏิทินรายเดือน เริ่มคอลัมน์แรกวันอาทิตย์ (เหมือนปฏิทินฝั่งเงิน) — เฉพาะการแสดงผล
 * สัปดาห์ฝึก/สรุปสัปดาห์ยังเริ่มวันจันทร์ (weekStart) ไม่เปลี่ยน
 */
export function calendarDays(month: MonthKey): DateKey[] {
  const first = `${month}-01`
  const last = `${month}-${String(daysInMonth(month)).padStart(2, '0')}`
  const sun0 = (d: DateKey) => weekdayOf(d) % 7 // อาทิตย์ = 0 … เสาร์ = 6
  const start = addDays(first, -sun0(first))
  const end = addDays(last, 6 - sun0(last))
  const out: DateKey[] = []
  for (let d = start; d <= end; d = addDays(d, 1)) out.push(d)
  return out
}

/** วันจันทร์ของสัปดาห์ที่มีวันนี้ */
export function weekStart(date: DateKey): DateKey {
  return addDays(date, 1 - weekdayOf(date))
}

export function formatKg(g: Grams): string {
  return String(Math.round(g / 10) / 100)
}

/** วินาที → "1:30" */
export function formatClock(totalSec: number): string {
  const s = Math.max(0, Math.ceil(totalSec))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/** มิลลิวินาที → "42:05" หรือ "1:02:05" */
export function formatDuration(totalMs: number): string {
  const s = Math.max(0, Math.floor(totalMs / 1000))
  const h = Math.floor(s / 3600)
  const mm = String(Math.floor((s % 3600) / 60))
  const ss = String(s % 60).padStart(2, '0')
  return h > 0 ? `${h}:${mm.padStart(2, '0')}:${ss}` : `${mm}:${ss}`
}

export function repsLabel(e: Pick<PlannedExercise, 'repsMin' | 'repsMax' | 'perSide'>): string {
  const r = e.repsMin === e.repsMax ? String(e.repsMin) : `${e.repsMin}–${e.repsMax}`
  return e.perSide ? `${r} /ข้าง` : r
}

/** ข้อความเป้าแบบเต็ม: "8–10 ครั้ง/ข้าง" */
export function targetLabel(e: Pick<PlannedExercise, 'repsMin' | 'repsMax' | 'perSide'>): string {
  const r = e.repsMin === e.repsMax ? String(e.repsMin) : `${e.repsMin}–${e.repsMax}`
  return `${r} ครั้ง${e.perSide ? '/ข้าง' : ''}`
}

/** ตัวเลือกจำนวนครั้งในแผงบันทึกเซ็ต: ช่วงแผน ±2 */
export function repChoices(e: Pick<PlannedExercise, 'repsMin' | 'repsMax'>): number[] {
  const out: number[] = []
  for (let r = Math.max(1, e.repsMin - 2); r <= Math.min(200, e.repsMax + 2); r++) out.push(r)
  return out
}

export function sortExercises<T extends Pick<FitExercise, 'sort' | 'name'>>(list: T[]): T[] {
  return [...list].sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name, 'th'))
}

export function sortTemplates(list: FitTemplate[]): FitTemplate[] {
  return [...list].sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name, 'th'))
}

export function snapshotPlan(template: Pick<FitTemplate, 'name'>, exercises: FitExercise[]): PlanSnapshot {
  return {
    name: template.name,
    exercises: sortExercises(exercises).map((e) => ({
      id: e.id, name: e.name, sets: e.sets, repsMin: e.repsMin, repsMax: e.repsMax, perSide: e.perSide, weightG: e.weightG, restSec: e.restSec,
    })),
  }
}

export function setsOf(sets: FitSet[], exerciseId: string): FitSet[] {
  return sets.filter((s) => s.exerciseId === exerciseId).sort((a, b) => a.setNo - b.setNo)
}

/** เซ็ตที่ควรทำต่อ: ท่าแรกตามลำดับแผนที่ยังทำไม่ครบ (ข้ามท่าได้ — นับเซ็ตที่ยังว่างตัวแรก) */
export function nextSet(plan: PlanSnapshot, sets: FitSet[]): { exercise: PlannedExercise; setNo: number } | null {
  for (const exercise of plan.exercises) {
    const done = new Set(setsOf(sets, exercise.id).map((s) => s.setNo))
    for (let n = 1; n <= exercise.sets; n++) if (!done.has(n)) return { exercise, setNo: n }
  }
  return null
}

export function progress(plan: PlanSnapshot, sets: FitSet[]): { done: number; planned: number } {
  let done = 0
  let planned = 0
  for (const e of plan.exercises) {
    planned += e.sets
    done += new Set(setsOf(sets, e.id).filter((s) => s.setNo <= e.sets).map((s) => s.setNo)).size
  }
  return { done, planned }
}

export type RestKind = 'set' | 'transition' | 'final'

/**
 * เวลาพักหลังบันทึกเซ็ต (sets = รวมเซ็ตที่เพิ่งบันทึกแล้ว)
 * - ยังมีเซ็ตของท่าเดิม → พักของท่านั้น
 * - ท่าถัดไปเป็นท่าอื่น → พักเปลี่ยนท่า (ค่าเดียวทั้งแอป)
 * - ครบทุกเซ็ตแล้ว → พักของท่านั้น และพักนี้หมดเมื่อไหร่ = จบการฝึก (เจ้านายเคาะ)
 */
export function restAfter(plan: PlanSnapshot, sets: FitSet[], exerciseId: string, settings: FitSettings): { sec: number; kind: RestKind; next: { exercise: PlannedExercise; setNo: number } | null } {
  const exercise = plan.exercises.find((e) => e.id === exerciseId)
  const own = exercise?.restSec ?? 0
  const next = nextSet(plan, sets)
  if (!next) return { sec: own, kind: 'final', next: null }
  if (next.exercise.id === exerciseId) return { sec: own, kind: 'set', next }
  return { sec: settings.transitionRestSec, kind: 'transition', next }
}

function lastLogged(sets: FitSet[]): FitSet | null {
  return sets.reduce<FitSet | null>((a, s) => (!a || ms(s.loggedAt) > ms(a.loggedAt) ? s : a), null)
}

/** พักที่กำลังนับอยู่ (ของเซ็ตล่าสุด) */
export function activeRest(session: FitSession, sets: FitSet[], nowMs: number): { untilMs: number; totalSec: number; set: FitSet } | null {
  if (session.endedAt) return null
  const last = lastLogged(sets)
  if (!last?.restUntil) return null
  const until = ms(last.restUntil)
  if (until <= nowMs) return null
  return { untilMs: until, totalSec: Math.max(1, Math.round((until - ms(last.loggedAt)) / 1000)), set: last }
}

/**
 * เวลาจบการฝึก (null = ยังฝึกอยู่)
 * - กดจบเองแล้ว → ใช้ค่าที่บันทึก
 * - ครบทุกเซ็ตและพักครั้งสุดท้ายหมดแล้ว → จบตอนพักหมด (รวมเวลาพักสุดท้าย)
 * - ไม่มีความเคลื่อนไหวเกิน 45 นาที → จบตอนพักของเซ็ตสุดท้ายหมด (หรือเวลาเริ่ม ถ้ายังไม่มีเซ็ต)
 */
export function resolveEnd(session: FitSession, sets: FitSet[], nowMs: number): string | null {
  if (session.endedAt) return session.endedAt
  // บันทึกเองอย่างเดียว (ยังไม่กดเริ่มฝึก) ไม่มีการจับเวลา → ไม่ปิดเอง
  if (session.startedAt === null) return null
  const startedAt = session.startedAt
  const last = lastLogged(sets)
  if (!last) return nowMs - ms(startedAt) > AUTO_CLOSE_MS ? startedAt : null
  const lastEnd = last.restUntil && ms(last.restUntil) > ms(last.loggedAt) ? last.restUntil : last.loggedAt
  // ท่าที่บันทึกเองไว้ก่อนกดเริ่มฝึก ไม่นับ — เริ่มนับจากตอนกดเริ่ม
  const restEnd = ms(lastEnd) >= ms(startedAt) ? lastEnd : startedAt
  if (!nextSet(session.plan, sets) && nowMs >= ms(restEnd)) return restEnd
  if (nowMs - ms(restEnd) > AUTO_CLOSE_MS) return restEnd
  return null
}

/** เวลาที่ใช้ฝึก นับจากกดเริ่มฝึก (บันทึกเองอย่างเดียว = 0) */
export function elapsedMs(session: FitSession, nowMs: number): number {
  if (session.startedAt === null) return 0
  const end = session.endedAt ? ms(session.endedAt) : nowMs
  return Math.max(0, end - ms(session.startedAt))
}

/** กำลังฝึกอยู่ (กดเริ่มแล้ว ยังไม่จบ) — นาฬิกาเดิน กันจอดับ */
export function isLive(session: Pick<FitSession, 'startedAt' | 'endedAt'> | null | undefined): boolean {
  return !!session && session.startedAt !== null && session.endedAt === null
}

/**
 * วันนี้นับว่า "ฝึกแล้ว" สำหรับจุดแดง/แจ้งเตือน: กดเริ่มฝึก หรือบันทึกเองครบทุกท่า (ตั้ง endedAt ไว้)
 * บันทึกเองไม่ครบ = ยังไม่นับ (จุดแดงค้าง)
 */
export function countsAsTrained(session: Pick<FitSession, 'startedAt' | 'endedAt'>): boolean {
  return session.startedAt !== null || session.endedAt !== null
}

/** เซ็ตที่บันทึกหลังกดเริ่มฝึก (ไม่รวมท่าที่บันทึกเองไว้ก่อน) */
export function setsSinceStart(session: Pick<FitSession, 'startedAt'>, sets: FitSet[]): FitSet[] {
  if (session.startedAt === null) return []
  const from = ms(session.startedAt)
  return sets.filter((s) => ms(s.loggedAt) >= from)
}

/** เซ็ตของท่านี้จากการฝึกครั้งก่อนหน้าวันที่กำหนด (ครั้งล่าสุดที่มีท่านี้) */
export function previousFor(exerciseId: string, sessions: FitSession[], sets: FitSet[], beforeDate: DateKey): FitSet[] {
  const earlier = sessions.filter((s) => s.date < beforeDate).sort((a, b) => b.date.localeCompare(a.date))
  for (const s of earlier) {
    const found = setsOf(sets.filter((x) => x.sessionId === s.id), exerciseId)
    if (found.length) return found
  }
  return []
}

/** น้ำหนักที่เลือกไว้ให้ในแผงบันทึก: เซ็ตก่อนหน้าในวันนี้ → เซ็ตเดียวกันครั้งก่อน → ตามแผน */
export function defaultWeight(exercise: PlannedExercise, setNo: number, todaySets: FitSet[], previous: FitSet[]): Grams | null {
  const before = setsOf(todaySets, exercise.id).filter((s) => s.setNo < setNo && s.weightG !== null)
  if (before.length) return before[before.length - 1].weightG
  const same = previous.find((s) => s.setNo === setNo && s.weightG !== null) ?? previous.find((s) => s.weightG !== null)
  if (same) return same.weightG
  return exercise.weightG
}

/**
 * วันเริ่มใช้แผน = วันที่สร้างชุดท่าแรก หรือวันที่มีการฝึกครั้งแรก (อันไหนก่อน) ตามเวลาไทย
 * วันก่อนหน้านั้นยังไม่มีแผน จึงไม่นับว่า "ไม่ได้ฝึก"
 */
export function planStart(templates: Pick<FitTemplate, 'createdAt'>[], sessions: Pick<FitSession, 'date'>[]): DateKey | null {
  const days = [
    ...templates.map((t) => Date.parse(t.createdAt)).filter((v) => Number.isFinite(v)).map((v) => bangkokToday(new Date(v))),
    ...sessions.map((s) => s.date),
  ]
  return days.length ? days.reduce((a, b) => (b < a ? b : a)) : null
}

export type DayKind = 'full' | 'partial' | 'missed' | 'rest' | 'today' | 'upcoming' | 'none'
export interface DayStatus { kind: DayKind; scheduledTemplateId: string | null; swapped: boolean }

/**
 * สถานะของแต่ละวันในประวัติ
 * full = ครบตามแผน · partial = ทำบางส่วน · missed = วันฝึกที่ไม่ได้ทำ · rest = วันพัก
 * swapped = วันนั้นเล่นชุดอื่นแทน/ชดเชยในวันพัก (ตารางสัปดาห์ไม่เลื่อน)
 */
export function dayStatus(date: DateKey, today: DateKey, schedule: FitSchedule, session: FitSession | undefined, sets: FitSet[], since: DateKey | null = null): DayStatus {
  const scheduledTemplateId = schedule[weekdayOf(date)]
  if (!session && (since === null || date < since)) return { kind: 'none', scheduledTemplateId, swapped: false }
  const planned = scheduledTemplateId !== null
  if (session) {
    const p = progress(session.plan, sets)
    const swapped = session.templateId !== scheduledTemplateId
    if (p.done === 0) {
      const over = date < today || session.endedAt !== null
      return { kind: over ? (planned ? 'missed' : 'rest') : 'today', scheduledTemplateId, swapped: false }
    }
    return { kind: p.done >= p.planned ? 'full' : 'partial', scheduledTemplateId, swapped }
  }
  if (date > today) return { kind: planned ? 'upcoming' : 'rest', scheduledTemplateId, swapped: false }
  if (date === today) return { kind: planned ? 'today' : 'rest', scheduledTemplateId, swapped: false }
  return { kind: planned ? 'missed' : 'rest', scheduledTemplateId, swapped: false }
}

/** สรุปสัปดาห์ (จันทร์–อาทิตย์) ที่มีวันนี้ */
export function weekSummary(today: DateKey, schedule: FitSchedule, sessions: FitSession[], sets: FitSet[], since: DateKey | null = null) {
  const start = weekStart(today)
  const days = WEEKDAYS.map((_, i) => addDays(start, i))
  // สัปดาห์แรกของแผน: นับเฉพาะวันฝึกตั้งแต่วันเริ่มแผน
  const plannedDays = days.filter((date) => schedule[weekdayOf(date)] !== null && (since === null || date >= since)).length
  let trainedDays = 0
  let setsDone = 0
  let setsPlanned = 0
  for (const date of days) {
    const s = sessions.find((x) => x.date === date)
    if (!s) continue
    const p = progress(s.plan, sets.filter((x) => x.sessionId === s.id))
    if (p.done > 0) trainedDays++
    setsDone += p.done
    setsPlanned += p.planned
  }
  return { start, days, plannedDays, trainedDays, setsDone, setsPlanned }
}

/** "2, 4, 8.5" → กรัม · เรียงจากเบาไปหนัก ตัดซ้ำ */
export function parseWeightsInput(raw: string): { ok: true; value: Grams[] } | { ok: false; error: string } {
  const parts = raw.split(/[,\s]+/).map((p) => p.trim()).filter(Boolean)
  if (!parts.length) return { ok: false, error: 'ใส่น้ำหนักอย่างน้อย 1 ค่า' }
  if (parts.length > 20) return { ok: false, error: 'ใส่ได้ไม่เกิน 20 ค่า' }
  const out = new Set<Grams>()
  for (const p of parts) {
    if (!/^\d{1,3}(\.\d{1,2})?$/.test(p)) return { ok: false, error: `"${p}" ไม่ใช่น้ำหนักที่ถูกต้อง` }
    const g = Math.round(Number(p) * 1000)
    if (g <= 0 || g > MAX_WEIGHT_G) return { ok: false, error: 'น้ำหนักต้องมากกว่า 0 และไม่เกิน 500 กก.' }
    out.add(g)
  }
  return { ok: true, value: [...out].sort((a, b) => a - b) }
}


/** เซ็ตที่จะทำในหน้าฝึก: ท่าที่เลือกเอง (ถ้ายังมีเซ็ตเหลือ) ไม่งั้นตามลำดับแผน */
export function targetSet(plan: PlanSnapshot, sets: FitSet[], focusExerciseId: string | null): { exercise: PlannedExercise; setNo: number } | null {
  const focus = focusExerciseId ? plan.exercises.find((e) => e.id === focusExerciseId) : undefined
  if (focus) {
    const done = new Set(setsOf(sets, focus.id).map((s) => s.setNo))
    for (let n = 1; n <= focus.sets; n++) if (!done.has(n)) return { exercise: focus, setNo: n }
  }
  return nextSet(plan, sets)
}

/** เวลาฝึกโดยประมาณ (นาที): เล่นเซ็ตละ ~45 วิ + พักระหว่างเซ็ต + พักเปลี่ยนท่า */
export function estimateMinutes(exercises: Pick<PlannedExercise, 'sets' | 'restSec'>[], transitionRestSec: number): number {
  if (!exercises.length) return 0
  let sec = 0
  exercises.forEach((e, i) => {
    sec += e.sets * 45 + Math.max(0, e.sets - 1) * e.restSec
    if (i < exercises.length - 1) sec += transitionRestSec
  })
  sec += exercises[exercises.length - 1].restSec // พักสุดท้ายนับรวม (กติกาเจ้านาย)
  return Math.max(1, Math.round(sec / 60))
}

/** "Goblet Squat (ขา)" → { main: 'Goblet Squat', sub: 'ขา' } ไว้แสดงชื่ออังกฤษเป็นหัว + ไทยเป็นบรรทัดรอง */
export function splitName(name: string): { main: string; sub: string | null } {
  const m = /^(.*\S)\s*\(([^()]+)\)\s*$/.exec(name.trim())
  return m ? { main: m[1], sub: m[2].trim() } : { main: name.trim(), sub: null }
}
