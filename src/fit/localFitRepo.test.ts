import { describe, expect, it } from 'vitest'
import { memoryKV, memorySlipStore, type SlipStore } from '../data/localRepo'
import { LocalFitRepo } from './localFitRepo'
import { snapshotPlan } from './logic'
import { applyDefaultPlan } from './seed'
import type { NewFitExercise } from './types'

const fresh = (images: SlipStore = memorySlipStore()) => new LocalFitRepo(memoryKV(), images)
const exercise = (templateId: string, over: Partial<NewFitExercise> = {}): NewFitExercise => ({
  templateId, name: 'Goblet Squat', sort: 0, sets: 4, repsMin: 10, repsMax: 12, perSide: false, weightG: 12000, restSec: 120,
  note: null, videoUrl: null, imageStartPath: null, imageEndPath: null, ...over,
})

describe('default plan', () => {
  it('loads the boss Push/Pull/Leg week once and refuses to overwrite an existing plan', async () => {
    const repo = fresh()
    await applyDefaultPlan(repo)
    const templates = await repo.listTemplates()
    expect(templates.map((t) => t.name)).toEqual(['Push', 'Pull', 'Leg'])
    const exercises = await repo.listExercises()
    expect(exercises).toHaveLength(12)
    const id = (name: string) => templates.find((t) => t.name === name)!.id
    expect(await repo.getSchedule()).toEqual({ 1: id('Push'), 2: id('Pull'), 3: null, 4: id('Push'), 5: id('Pull'), 6: id('Leg'), 7: null })
    const row = exercises.find((e) => e.name.startsWith('One-Arm'))!
    expect(row).toMatchObject({ sets: 4, repsMin: 8, repsMax: 10, perSide: true, restSec: 120, weightG: null })
    expect(exercises.find((e) => e.name.startsWith('Standing Dumbbell Calf'))).toMatchObject({ repsMin: 15, repsMax: 20, restSec: 60 })
    await expect(applyDefaultPlan(repo)).rejects.toThrow('มีแผนอยู่แล้ว')
    expect(await repo.listExercises()).toHaveLength(12)
  })
})

describe('LocalFitRepo rules', () => {
  it('validates plans before saving', async () => {
    const repo = fresh()
    const t = await repo.saveTemplate({ name: ' Leg ', sort: 0 })
    expect(t.name).toBe('Leg')
    await expect(repo.saveTemplate({ name: '   ', sort: 0 })).rejects.toThrow('ตั้งชื่อชุดท่า')
    await expect(repo.saveExercise(exercise(t.id, { repsMin: 12, repsMax: 10 }))).rejects.toThrow('ไม่น้อยกว่าต่ำสุด')
    await expect(repo.saveExercise(exercise(t.id, { sets: 0 }))).rejects.toThrow('1–20')
    await expect(repo.saveExercise(exercise(t.id, { restSec: 1000 }))).rejects.toThrow('เวลาพัก')
    await expect(repo.saveExercise(exercise(t.id, { videoUrl: 'javascript:alert(1)' }))).rejects.toThrow('https://')
    await expect(repo.saveExercise(exercise('missing'))).rejects.toThrow('ไม่พบชุดท่า')
    await expect(repo.saveSettings({ transitionRestSec: 120, weightsG: [] })).rejects.toThrow('น้ำหนักดัมเบล')
    await expect(repo.setScheduleDay(1, 'missing')).rejects.toThrow('ไม่พบชุดท่า')
  })

  it('persists across reloads from the same storage', async () => {
    const kv = memoryKV()
    const images = memorySlipStore()
    const a = new LocalFitRepo(kv, images)
    const t = await a.saveTemplate({ name: 'Push', sort: 0 })
    await a.saveExercise(exercise(t.id))
    await a.saveSettings({ transitionRestSec: 150, weightsG: [2000, 4000] })
    const b = new LocalFitRepo(kv, images)
    expect(await b.listExercises()).toHaveLength(1)
    expect(await b.getSettings()).toEqual({ transitionRestSec: 150, weightsG: [2000, 4000] })
  })

  it('keeps one workout per day, overwrites a double-tapped set and deletes sets with the workout', async () => {
    const repo = fresh()
    const t = await repo.saveTemplate({ name: 'Leg', sort: 0 })
    const e = await repo.saveExercise(exercise(t.id))
    const plan = snapshotPlan(t, [e])
    const s = await repo.startSession({ date: '2026-11-28', templateId: t.id, plan, startedAt: '2026-11-28T11:00:00Z' })
    await expect(repo.startSession({ date: '2026-11-28', templateId: t.id, plan, startedAt: '2026-11-28T12:00:00Z' })).rejects.toThrow('เริ่มฝึกไปแล้ว')
    const first = await repo.logSet({ sessionId: s.id, exerciseId: e.id, setNo: 1, reps: 10, weightG: 12000, loggedAt: '2026-11-28T11:02:00Z', restUntil: '2026-11-28T11:04:00Z' })
    const again = await repo.logSet({ sessionId: s.id, exerciseId: e.id, setNo: 1, reps: 11, weightG: 12000, loggedAt: '2026-11-28T11:02:01Z', restUntil: '2026-11-28T11:04:01Z' })
    expect(again.id).toBe(first.id)
    expect((await repo.listSets([s.id])).map((x) => x.reps)).toEqual([11])
    await expect(repo.logSet({ ...again, restUntil: '2026-11-28T11:00:00Z' })).rejects.toThrow('เวลาพัก')
    await expect(repo.updateSet(first.id, { reps: -1 })).rejects.toThrow('จำนวนครั้ง')
    await repo.finishSession(s.id, '2026-11-28T11:40:00Z')
    await repo.finishSession(s.id, '2026-11-28T12:40:00Z') // จบแล้วไม่ทับ
    expect((await repo.listSessions('2026-11-28', '2026-11-28'))[0].endedAt).toBe('2026-11-28T11:40:00Z')
    await repo.deleteSession(s.id)
    expect(await repo.listSets([s.id])).toEqual([])
  })

  it('stores a hand-logged day without a start time, then starts, cancels back and marks it done', async () => {
    const repo = fresh()
    const t = await repo.saveTemplate({ name: 'Push', sort: 0 })
    const e = await repo.saveExercise(exercise(t.id))
    const s = await repo.startSession({ date: '2026-11-29', templateId: t.id, plan: snapshotPlan(t, [e]), startedAt: null })
    expect(s).toMatchObject({ startedAt: null, endedAt: null })
    await repo.logSet({ sessionId: s.id, exerciseId: e.id, setNo: 1, reps: 10, weightG: 8000, loggedAt: '2026-11-29T02:00:00Z', restUntil: null })
    await repo.updateSession(s.id, { startedAt: '2026-11-29T11:00:00Z' })
    expect((await repo.listSessions('2026-11-29', '2026-11-29'))[0].startedAt).toBe('2026-11-29T11:00:00Z')
    await expect(repo.updateSession(s.id, { endedAt: '2026-11-29T10:00:00Z' })).rejects.toThrow('เวลาจบ') // จบก่อนเริ่มไม่ได้
    await expect(repo.updateSession(s.id, { startedAt: 'เมื่อวาน' })).rejects.toThrow('เวลาเริ่ม')
    await repo.updateSession(s.id, { startedAt: null })
    await repo.updateSession(s.id, { endedAt: '2026-11-29T02:05:00Z' }) // บันทึกเองครบ: จบได้โดยไม่มีเวลาเริ่ม
    expect((await repo.listSessions('2026-11-29', '2026-11-29'))[0]).toMatchObject({ startedAt: null, endedAt: '2026-11-29T02:05:00Z' })
    await repo.updateSession(s.id, { endedAt: null })
    expect((await repo.listSessions('2026-11-29', '2026-11-29'))[0].endedAt).toBeNull()
    await expect(repo.updateSession('missing', { endedAt: null })).rejects.toThrow('ไม่พบ')
    expect(await repo.listSets([s.id])).toHaveLength(1)
  })

  it('keeps history when the plan is deleted and frees the weekday and images', async () => {
    const images = memorySlipStore()
    const repo = fresh(images)
    const t = await repo.saveTemplate({ name: 'Pull', sort: 0 })
    const start = await repo.uploadImage(new Blob(['a']))
    const end = await repo.uploadImage(new Blob(['b']))
    const e = await repo.saveExercise(exercise(t.id, { imageStartPath: start, imageEndPath: end }))
    await repo.setScheduleDay(2, t.id)
    const s = await repo.startSession({ date: '2026-11-24', templateId: t.id, plan: snapshotPlan(t, [e]), startedAt: '2026-11-24T11:00:00Z' })
    expect(await repo.deleteTemplate(t.id)).toBeNull()
    expect(await repo.listExercises()).toEqual([])
    expect((await repo.getSchedule())[2]).toBeNull()
    const kept = (await repo.listSessions('2026-11-24', '2026-11-24'))[0]
    expect(kept).toMatchObject({ id: s.id, templateId: null })
    expect(kept.plan.exercises[0].name).toBe('Goblet Squat')
    expect(await images.get(start)).toBeNull()
    expect(await images.get(end)).toBeNull()
  })

  it('warns instead of failing when an image cannot be removed', async () => {
    const broken: SlipStore = { ...memorySlipStore(), del: async () => { throw new Error('disk') } }
    const repo = fresh(broken)
    const t = await repo.saveTemplate({ name: 'Push', sort: 0 })
    const e = await repo.saveExercise(exercise(t.id, { imageStartPath: 'local/exercises/x.jpg' }))
    expect(await repo.deleteExercise(e.id)).toBe('ลบท่าแล้ว แต่ลบรูปท่าบางรูปไม่สำเร็จ')
    expect(await repo.listExercises()).toEqual([])
  })
})
