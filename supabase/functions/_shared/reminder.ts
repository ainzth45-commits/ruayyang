// แจ้งเตือนวันฝึก 07:00 + ตัวเลขบนไอคอน — โมดูล pure ไม่มี import
// ใช้ร่วมกันทั้งหน้าเว็บ (src/fit/reminder.ts) และ Edge Function (supabase/functions/_shared/reminder.ts)
// ⚠️ สองไฟล์ต้องเหมือนกันทุกไบต์ (มีเทสเทียบ) — แก้ที่ src แล้วคัดลอกไป _shared

/** 'YYYY-MM-DD' ตามเวลาไทย */
export type DayKey = string

/** เวลาเริ่มนับวันฝึกของวันนี้ / เวลาส่งแจ้งเตือน (นาทีหลังเที่ยงคืน เวลาไทย) */
export const REMIND_AT_MINUTES = 7 * 60
/** ตัวเลขบนไอคอนสูงสุด */
export const BADGE_CAP = 99

export interface ReminderState {
  today: DayKey
  /** นาทีของวันนี้ตามเวลาไทย */
  minutes: number
  /** วันในสัปดาห์แบบ ISO (1 = จันทร์ … 7 = อาทิตย์) → ชุดท่า (null/ไม่มี = วันพัก) */
  schedule: Partial<Record<number, string | null>>
  /** วันที่ที่นับว่าฝึกแล้ว = กดเริ่มฝึก หรือบันทึกเองครบทุกท่า (ลำดับไม่สำคัญ) */
  sessionDates: DayKey[]
  /** วันเริ่มใช้แผน (null = ยังไม่มีแผน) */
  planStart: DayKey | null
}

/** วันที่และนาทีตามเวลาไทย (UTC+7 ไม่มี DST) ไม่ขึ้นกับ timezone เครื่อง */
export function bangkokNow(now: Date): { today: DayKey; minutes: number } {
  const t = new Date(now.getTime() + 7 * 3600_000)
  return { today: t.toISOString().slice(0, 10), minutes: t.getUTCHours() * 60 + t.getUTCMinutes() }
}

function parse(d: DayKey): number {
  const [y, m, day] = d.split('-').map(Number)
  return Date.UTC(y, m - 1, day)
}

function isoWeekday(ms: number): number {
  const js = new Date(ms).getUTCDay()
  return js === 0 ? 7 : js
}

const DAY_MS = 86_400_000

/**
 * จำนวนวันฝึกตามแผนที่ยังไม่ได้ฝึก นับตั้งแต่วันถัดจากครั้งล่าสุดที่ฝึก (หรือวันเริ่มแผน)
 * วันนี้นับเมื่อเลย 07:00 แล้วเท่านั้น
 */
export function pendingCount(s: ReminderState): number {
  if (!s.planStart) return 0
  const last = s.sessionDates.reduce<DayKey | null>((a, d) => (a === null || d > a ? d : a), null)
  let from = parse(s.planStart)
  if (last !== null) from = Math.max(from, parse(last) + DAY_MS)
  const today = parse(s.today)
  const until = s.minutes >= REMIND_AT_MINUTES ? today : today - DAY_MS
  let count = 0
  for (let d = from; d <= until && count < BADGE_CAP; d += DAY_MS) {
    if (s.schedule[isoWeekday(d)]) count++
  }
  return count
}

/** ส่งแจ้งเตือนวันนี้ไหม: วันฝึกตามแผน · เลย 07:00 แล้ว · วันนี้ยังไม่ได้ฝึก · แผนเริ่มแล้ว */
export function shouldNotify(s: ReminderState): boolean {
  if (!s.planStart || s.today < s.planStart) return false
  if (s.minutes < REMIND_AT_MINUTES) return false
  if (!s.schedule[isoWeekday(parse(s.today))]) return false
  return !s.sessionDates.includes(s.today)
}

/** ชุดท่าตามตารางของวันนั้น (null = วันพัก) */
export function scheduledTemplate(s: Pick<ReminderState, 'schedule' | 'today'>): string | null {
  return s.schedule[isoWeekday(parse(s.today))] ?? null
}

export function reminderMessage(m: { templateName: string; exerciseCount: number; pending: number }): { title: string; body: string } {
  const owed = m.pending > 1 ? `ค้างฝึกอีก ${m.pending - 1} วัน` : 'กดเริ่มฝึกได้เลย'
  return { title: `ฟิตยัง? วันนี้ ${m.templateName}`, body: `${m.exerciseCount} ท่า · ${owed}` }
}
