import type { DateKey } from '../domain/types'

/** น้ำหนักเป็น "กรัม" (integer) กันทศนิยมเพี้ยน — แปลงเป็น กก. เฉพาะตอนแสดงผล */
export type Grams = number
/** ISO: 1 = จันทร์ … 7 = อาทิตย์ */
export type Weekday = 1 | 2 | 3 | 4 | 5 | 6 | 7
export const WEEKDAYS: Weekday[] = [1, 2, 3, 4, 5, 6, 7]

export interface FitTemplate {
  id: string
  name: string
  sort: number
  /** เวลาสร้างชุด — ใช้หาวันเริ่มแผน (วันก่อนหน้านั้นไม่นับว่า "ไม่ได้ฝึก") */
  createdAt: string
}

export interface FitExercise {
  id: string
  templateId: string
  name: string
  sort: number
  sets: number
  repsMin: number
  repsMax: number
  perSide: boolean
  weightG: Grams | null
  restSec: number
  note: string | null
  videoUrl: string | null
  imageStartPath: string | null
  imageEndPath: string | null
}
export type NewFitExercise = Omit<FitExercise, 'id'>

/** วันในสัปดาห์ → ชุดท่า (null = วันพัก) */
export type FitSchedule = Record<Weekday, string | null>

export interface FitSettings {
  transitionRestSec: number
  weightsG: Grams[]
}

/** สำเนาท่า ณ ตอนกดเริ่มฝึก */
export interface PlannedExercise {
  id: string
  name: string
  sets: number
  repsMin: number
  repsMax: number
  perSide: boolean
  weightG: Grams | null
  restSec: number
}
export interface PlanSnapshot {
  name: string
  exercises: PlannedExercise[]
}

export interface FitSession {
  id: string
  date: DateKey
  templateId: string | null
  plan: PlanSnapshot
  /** กดเริ่มฝึก (จับเวลา) · null = บันทึกท่าที่เล่นเองระหว่างวัน ยังไม่ได้กดเริ่มฝึก */
  startedAt: string | null
  /** จบการฝึก · ถ้าบันทึกเองอย่างเดียว = เวลาที่บันทึกครบทุกท่า (ยังไม่ครบ = null) */
  endedAt: string | null
}

export interface FitSet {
  id: string
  sessionId: string
  exerciseId: string
  setNo: number
  reps: number
  weightG: Grams | null
  loggedAt: string
  restUntil: string | null
}
export type NewFitSet = Omit<FitSet, 'id'>
