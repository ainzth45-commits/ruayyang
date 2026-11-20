// แผนตั้งต้น (Push / Pull / Leg) ตามที่เจ้านายใช้อยู่ — ใช้เมื่อยังไม่มีแผน แก้ทีหลังได้ทั้งหมดในหน้าแผน
// เวลาพัก: ท่าหลัก 2 นาที · ท่าเล็ก 1 นาที (ค่าเริ่มต้น ปรับรายท่าได้) · น้ำหนักยังไม่ระบุ ให้เลือกตอนเซ็ตแรก
import type { Weekday } from './types'

export interface DefaultExercise {
  name: string
  sets: number
  repsMin: number
  repsMax: number
  perSide?: boolean
  restSec: number
}

export interface DefaultTemplate {
  key: 'push' | 'pull' | 'leg'
  name: string
  exercises: DefaultExercise[]
}

export const DEFAULT_TEMPLATES: DefaultTemplate[] = [
  {
    key: 'push',
    name: 'Push',
    exercises: [
      { name: 'Incline Dumbbell Bench Press (อกบน)', sets: 4, repsMin: 8, repsMax: 10, restSec: 120 },
      { name: 'Seated Dumbbell Shoulder Press (ไหล่กว้าง)', sets: 3, repsMin: 8, repsMax: 10, restSec: 120 },
      { name: 'Dumbbell Lateral Raise (ไหล่ข้าง)', sets: 4, repsMin: 12, repsMax: 15, restSec: 60 },
      { name: 'Overhead Dumbbell Triceps Extension (หลังแขน)', sets: 3, repsMin: 10, repsMax: 12, restSec: 60 },
    ],
  },
  {
    key: 'pull',
    name: 'Pull',
    exercises: [
      { name: 'One-Arm Dumbbell Row (ปีกหลัง)', sets: 4, repsMin: 8, repsMax: 10, perSide: true, restSec: 120 },
      { name: 'Chest-Supported Incline Row (หลัง)', sets: 3, repsMin: 10, repsMax: 12, restSec: 120 },
      { name: 'Incline Dumbbell Rear Delt Fly (ไหล่หลัง)', sets: 3, repsMin: 12, repsMax: 15, restSec: 60 },
      { name: 'Incline Dumbbell Curl (แขนหน้า)', sets: 3, repsMin: 10, repsMax: 12, restSec: 60 },
    ],
  },
  {
    key: 'leg',
    name: 'Leg',
    exercises: [
      { name: 'Goblet Squat', sets: 4, repsMin: 10, repsMax: 12, restSec: 120 },
      { name: 'RDL', sets: 4, repsMin: 8, repsMax: 10, restSec: 120 },
      { name: 'Bulgarian Split Squat', sets: 3, repsMin: 8, repsMax: 10, perSide: true, restSec: 120 },
      { name: 'Standing Dumbbell Calf Raise (น่อง)', sets: 3, repsMin: 15, repsMax: 20, restSec: 60 },
    ],
  },
]

/** จ Push · อ Pull · พ พัก · พฤ Push · ศ Pull · ส Leg · อา พัก */
export const DEFAULT_WEEK: Record<Weekday, DefaultTemplate['key'] | null> = { 1: 'push', 2: 'pull', 3: null, 4: 'push', 5: 'pull', 6: 'leg', 7: null }
