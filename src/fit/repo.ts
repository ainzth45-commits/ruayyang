import type { DateKey } from '../domain/types'
import { MAX_WEIGHT_G } from './logic'
import type { FitExercise, FitSchedule, FitSession, FitSet, FitSettings, FitTemplate, NewFitExercise, NewFitSet, Weekday } from './types'

/**
 * ชั้นข้อมูลโหมดฟิต — แยกจาก Repo ฝั่งเงิน · มี 2 แบบ: Supabase (ใช้จริง) / Local (preview ในเครื่อง)
 * ทุกเมธอด throw Error ที่มี message ภาษาไทย ให้ UI แสดง toast ได้เลย
 */
export interface FitRepo {
  readonly kind: 'supabase' | 'local'

  /**
   * ฐานข้อมูลมีตารางโหมดฟิตแล้วหรือยัง (ยังไม่รัน migration = false)
   * แอปใช้ตัดสินว่าจะแสดงสวิตช์โหมดฟิตไหม — ไม่ throw: เช็กไม่ได้ถือว่ายังไม่พร้อม
   */
  isReady(): Promise<boolean>

  listTemplates(): Promise<FitTemplate[]>
  saveTemplate(t: Omit<FitTemplate, 'id' | 'createdAt'> & { id?: string }): Promise<FitTemplate>
  /** ลบชุด + ท่าในชุด (ประวัติการฝึกยังอยู่) · คืนคำเตือนถ้าล้างรูปท่าไม่ครบ */
  deleteTemplate(id: string): Promise<string | null>

  listExercises(): Promise<FitExercise[]>
  saveExercise(e: NewFitExercise & { id?: string }): Promise<FitExercise>
  deleteExercise(id: string): Promise<string | null>

  getSchedule(): Promise<FitSchedule>
  setScheduleDay(day: Weekday, templateId: string | null): Promise<void>

  getSettings(): Promise<FitSettings>
  saveSettings(s: FitSettings): Promise<void>

  listSessions(from: DateKey, to: DateKey): Promise<FitSession[]>
  startSession(s: Omit<FitSession, 'id' | 'endedAt'>): Promise<FitSession>
  /** บันทึกเวลาจบ (ไม่ทับถ้าจบไปแล้ว) */
  finishSession(id: string, endedAt: string): Promise<void>
  /**
   * แก้เวลาเริ่ม/จบโดยตรง — ใช้กับการบันทึกเอง: กดเริ่มฝึกต่อจากท่าที่บันทึกไว้ (startedAt) ·
   * ยกเลิกกลับเป็นบันทึกเอง (startedAt = null) · บันทึกเองครบ/ไม่ครบ (endedAt)
   */
  updateSession(id: string, patch: Partial<Pick<FitSession, 'startedAt' | 'endedAt'>>): Promise<void>
  deleteSession(id: string): Promise<void>

  listSets(sessionIds: string[]): Promise<FitSet[]>
  /** บันทึกเซ็ตใหม่ — กดซ้ำเซ็ตเดิมจะทับค่าเดิม ไม่เกิดแถวซ้ำ */
  logSet(s: NewFitSet): Promise<FitSet>
  updateSet(id: string, patch: Partial<Pick<FitSet, 'reps' | 'weightG' | 'restUntil'>>): Promise<void>
  deleteSet(id: string): Promise<void>

  /** ลงทะเบียนเครื่องรับแจ้งเตือนวันฝึก (ซ้ำ endpoint เดิม = อัปเดตกุญแจ) */
  savePushSubscription(s: PushKeys): Promise<void>
  deletePushSubscription(endpoint: string): Promise<void>
  /** ส่งแจ้งเตือนทดลองไปทุกเครื่องของผู้ใช้นี้ทันที · คืนจำนวนเครื่องที่ส่งสำเร็จ */
  sendTestPush(): Promise<number>

  uploadImage(file: Blob): Promise<string>
  imageUrl(path: string): Promise<string>
  deleteImage(path: string): Promise<void>
}

/** ข้อมูลจาก PushSubscription.toJSON() ของเบราว์เซอร์ */
export interface PushKeys { endpoint: string; p256dh: string; auth: string }

export function validatePushKeys(s: PushKeys): void {
  if (typeof s.endpoint !== 'string' || !/^https:\/\//.test(s.endpoint) || s.endpoint.length > 1000) throw new Error('ข้อมูลการแจ้งเตือนของเครื่องนี้ไม่ถูกต้อง')
  if (typeof s.p256dh !== 'string' || s.p256dh.length < 20 || s.p256dh.length > 200) throw new Error('ข้อมูลการแจ้งเตือนของเครื่องนี้ไม่ถูกต้อง')
  if (typeof s.auth !== 'string' || s.auth.length < 8 || s.auth.length > 100) throw new Error('ข้อมูลการแจ้งเตือนของเครื่องนี้ไม่ถูกต้อง')
}

const int = (v: unknown, min: number, max: number) => typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max

export function validateTemplate(t: Pick<FitTemplate, 'name' | 'sort'>): void {
  const name = t.name.trim()
  if (!name) throw new Error('กรุณาตั้งชื่อชุดท่า')
  if (name.length > 40) throw new Error('ชื่อชุดท่ายาวเกิน 40 ตัวอักษร')
  if (!int(t.sort, -1_000_000, 1_000_000)) throw new Error('ลำดับชุดท่าไม่ถูกต้อง')
}

export function validateExercise(e: NewFitExercise): void {
  const name = e.name.trim()
  if (!name) throw new Error('กรุณาตั้งชื่อท่า')
  if (name.length > 80) throw new Error('ชื่อท่ายาวเกิน 80 ตัวอักษร')
  if (!int(e.sets, 1, 20)) throw new Error('จำนวนเซ็ตต้องอยู่ระหว่าง 1–20')
  if (!int(e.repsMin, 1, 100) || !int(e.repsMax, 1, 100)) throw new Error('จำนวนครั้งต้องอยู่ระหว่าง 1–100')
  if (e.repsMax < e.repsMin) throw new Error('จำนวนครั้งสูงสุดต้องไม่น้อยกว่าต่ำสุด')
  if (e.weightG !== null && !int(e.weightG, 0, MAX_WEIGHT_G)) throw new Error('น้ำหนักไม่ถูกต้อง')
  if (!int(e.restSec, 0, 900)) throw new Error('เวลาพักต้องอยู่ระหว่าง 0–15 นาที')
  if (e.note !== null && e.note.length > 300) throw new Error('โน้ตยาวเกิน 300 ตัวอักษร')
  if (e.videoUrl !== null && (e.videoUrl.length > 500 || !e.videoUrl.startsWith('https://'))) throw new Error('ลิงก์ดูท่าต้องขึ้นต้นด้วย https://')
  for (const p of [e.imageStartPath, e.imageEndPath]) if (p !== null && (!p.trim() || p.length > 200)) throw new Error('ข้อมูลรูปท่าไม่ถูกต้อง')
  if (!int(e.sort, -1_000_000, 1_000_000)) throw new Error('ลำดับท่าไม่ถูกต้อง')
}

export function validateSettings(s: FitSettings): void {
  if (!int(s.transitionRestSec, 0, 900)) throw new Error('เวลาพักเปลี่ยนท่าต้องอยู่ระหว่าง 0–15 นาที')
  if (!Array.isArray(s.weightsG) || s.weightsG.length < 1 || s.weightsG.length > 20 || !s.weightsG.every((g) => int(g, 1, MAX_WEIGHT_G))) throw new Error('รายการน้ำหนักดัมเบลไม่ถูกต้อง')
}

/** เวลาเริ่ม/จบของการฝึก: ต้องเป็นเวลาจริง และจบไม่ก่อนเริ่ม */
export function validateSessionTimes(startedAt: string | null, endedAt: string | null): void {
  if (startedAt !== null && Number.isNaN(Date.parse(startedAt))) throw new Error('เวลาเริ่มฝึกไม่ถูกต้อง')
  if (endedAt !== null && Number.isNaN(Date.parse(endedAt))) throw new Error('เวลาจบการฝึกไม่ถูกต้อง')
  if (startedAt !== null && endedAt !== null && Date.parse(endedAt) < Date.parse(startedAt)) throw new Error('เวลาจบการฝึกไม่ถูกต้อง')
}

export function validateSet(s: Pick<NewFitSet, 'setNo' | 'reps' | 'weightG' | 'loggedAt' | 'restUntil'>): void {
  if (!int(s.setNo, 1, 20)) throw new Error('ลำดับเซ็ตไม่ถูกต้อง')
  if (!int(s.reps, 0, 200)) throw new Error('จำนวนครั้งต้องอยู่ระหว่าง 0–200')
  if (s.weightG !== null && !int(s.weightG, 0, MAX_WEIGHT_G)) throw new Error('น้ำหนักไม่ถูกต้อง')
  if (Number.isNaN(Date.parse(s.loggedAt))) throw new Error('เวลาบันทึกเซ็ตไม่ถูกต้อง')
  if (s.restUntil !== null && (Number.isNaN(Date.parse(s.restUntil)) || Date.parse(s.restUntil) < Date.parse(s.loggedAt))) throw new Error('เวลาพักไม่ถูกต้อง')
}
