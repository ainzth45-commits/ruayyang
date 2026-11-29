// ข้อมูลจำลองโหมดฟิตสำหรับ preview (dev เท่านั้น ไม่ใช่ข้อมูลจริง) — ให้ลองกดได้หลายสถานะ:
// ฝึกครบ · ทำบางส่วน · ไม่ได้ฝึก · บันทึกเองครบ · บันทึกเองบางท่า + วันนี้มีโปรแกรมให้ลองบันทึกเอง
// ไม่ลบ/ไม่ทับอะไร: ใส่แผนเฉพาะเมื่อยังไม่มีแผน · ใส่ประวัติเฉพาะวันที่ยังไม่มีการฝึก (รูปท่าที่ใส่ไว้แล้วอยู่ครบ)
import { addDays } from '../domain/month'
import type { DateKey } from '../domain/types'
import { snapshotPlan, sortExercises, weekdayOf } from './logic'
import { setTodayPick } from './prefs'
import type { FitRepo } from './repo'
import { applyDefaultPlan } from './seed'
import type { PlanSnapshot } from './types'

/** 18:00 เวลาไทยของวันนั้น */
const evening = (d: DateKey) => Date.parse(`${d}T11:00:00Z`)

/** แผนตั้งต้นไม่ได้ตั้งน้ำหนัก → ข้อมูลจำลองใส่ดัมเบลพอสมจริง (ท่าแยกส่วนเบากว่า) */
const demoWeight = (name: string) => (/raise|fly|curl|extension|kickback/i.test(name) ? 4000 : 12000)

type Kind = 'full' | 'partial' | 'missed' | 'quick-full' | 'quick-partial'
/** ย้อนหลังจากเมื่อวาน: วันฝึกตามแผนแต่ละวันได้สถานะตามลำดับนี้ (วนซ้ำ) */
const PATTERN: Kind[] = ['quick-partial', 'full', 'missed', 'quick-full', 'full', 'partial', 'full', 'full']

/** คืนจำนวนวันที่ใส่ประวัติเพิ่ม */
export async function seedFitDemo(repo: FitRepo, today: DateKey): Promise<number> {
  if (!(await repo.listTemplates()).length) await applyDefaultPlan(repo)
  const taken = new Set((await repo.listSessions(addDays(today, -16), today)).map((s) => s.date))
  let added = 0
  const [templates, exercises, schedule] = await Promise.all([repo.listTemplates(), repo.listExercises(), repo.getSchedule()])
  const planOf = (templateId: string): PlanSnapshot | null => {
    const t = templates.find((x) => x.id === templateId)
    return t ? snapshotPlan(t, sortExercises(exercises.filter((e) => e.templateId === templateId))) : null
  }

  let k = 0
  for (let back = 1; back <= 16; back++) {
    const date = addDays(today, -back)
    const templateId = schedule[weekdayOf(date)]
    if (!templateId) continue
    const plan = planOf(templateId)
    if (!plan) continue
    const kind = PATTERN[k++ % PATTERN.length]
    if (kind === 'missed' || taken.has(date)) continue
    added++
    const quick = kind.startsWith('quick')
    const t0 = evening(date)
    const s = await repo.startSession({ date, templateId, plan, startedAt: quick ? null : new Date(t0).toISOString() })
    // บางส่วน = ครึ่งแรกของท่า
    const list = kind === 'partial' || kind === 'quick-partial' ? plan.exercises.slice(0, Math.ceil(plan.exercises.length / 2)) : plan.exercises
    let at = quick ? Date.parse(`${date}T03:00:00Z`) : t0 + 60_000 // บันทึกเอง = ตอนสาย
    for (const ex of list) {
      for (let n = 1; n <= ex.sets; n++) {
        const reps = n === ex.sets ? ex.repsMin : ex.repsMax
        await repo.logSet({ sessionId: s.id, exerciseId: ex.id, setNo: n, reps, weightG: ex.weightG ?? demoWeight(ex.name), loggedAt: new Date(at).toISOString(), restUntil: quick ? null : new Date(at + ex.restSec * 1000).toISOString() })
        at += quick ? 60_000 : 45_000 + ex.restSec * 1000
      }
    }
    if (kind === 'quick-full') await repo.updateSession(s.id, { endedAt: new Date(at).toISOString() })
    else if (!quick) await repo.finishSession(s.id, new Date(at).toISOString())
  }

  // วันนี้เป็นวันพัก → เลือก Push ไว้เป็น "เล่นแทน" ให้มีการ์ดท่าลองกดบันทึกเองได้ทันที
  if (!schedule[weekdayOf(today)] && !taken.has(today)) {
    const push = templates.find((t) => t.name === 'Push') ?? templates[0]
    if (push) setTodayPick(today, push.id)
  }
  return added
}

/**
 * ข้อมูลจำลองรุ่นแรก (v1) ใส่น้ำหนักว่าง = "ไม่ใช้ดัมเบล" ทำให้แผ่นบันทึกเองเดาผิด → ลบเฉพาะวันที่ v1 สร้าง แล้วใส่ใหม่
 * จำวันของ v1 ได้จากเวลาที่ตั้งตายตัว (เริ่ม 18:00:00.000 ตรง / บันทึกเองเซ็ตแรก 10:00:00.000 ตรง เวลาไทย) — ที่กดเองไม่ถูกแตะ
 */
export async function removeV1Demo(repo: FitRepo, today: DateKey): Promise<number> {
  const sessions = (await repo.listSessions(addDays(today, -16), addDays(today, -1)))
  const sets = await repo.listSets(sessions.map((s) => s.id))
  let removed = 0
  for (const s of sessions) {
    const mine = sets.filter((x) => x.sessionId === s.id)
    const first = mine.reduce<string | null>((a, x) => (a === null || x.loggedAt < a ? x.loggedAt : a), null)
    const v1 = (s.startedAt !== null && Date.parse(s.startedAt) === evening(s.date))
      || (s.startedAt === null && first !== null && Date.parse(first) === Date.parse(`${s.date}T03:00:00Z`))
    if (v1 && mine.length && mine.every((x) => x.weightG === null)) {
      await repo.deleteSession(s.id)
      removed++
    }
  }
  return removed
}

