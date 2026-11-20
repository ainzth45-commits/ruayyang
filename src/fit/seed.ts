import { DEFAULT_TEMPLATES, DEFAULT_WEEK } from './defaultPlan'
import type { FitRepo } from './repo'
import { WEEKDAYS } from './types'

/** ใส่แผน Push/Pull/Leg + ตารางสัปดาห์ตั้งต้น — กันกดซ้ำ: ใส่ได้เฉพาะตอนยังไม่มีชุดท่าเลย */
export async function applyDefaultPlan(repo: FitRepo): Promise<void> {
  if ((await repo.listTemplates()).length > 0) throw new Error('มีแผนอยู่แล้ว แก้ในหน้าแผนได้เลย')
  const ids: Record<string, string> = {}
  for (const [i, t] of DEFAULT_TEMPLATES.entries()) {
    const saved = await repo.saveTemplate({ name: t.name, sort: i })
    ids[t.key] = saved.id
    for (const [j, e] of t.exercises.entries()) {
      await repo.saveExercise({
        templateId: saved.id, name: e.name, sort: j, sets: e.sets, repsMin: e.repsMin, repsMax: e.repsMax, perSide: e.perSide ?? false,
        weightG: null, restSec: e.restSec, note: null, videoUrl: null, imageStartPath: null, imageEndPath: null,
      })
    }
  }
  for (const d of WEEKDAYS) {
    const key = DEFAULT_WEEK[d]
    await repo.setScheduleDay(d, key ? ids[key] : null)
  }
}
