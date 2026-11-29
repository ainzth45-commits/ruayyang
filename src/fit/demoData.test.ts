import { describe, expect, it } from 'vitest'
import { memoryKV, memorySlipStore } from '../data/localRepo'
import { removeV1Demo, seedFitDemo } from './demoData'
import { LocalFitRepo } from './localFitRepo'
import { countsAsTrained, dayStatus, planStart } from './logic'
import { badgeCount } from './push'
import { applyDefaultPlan } from './seed'

describe('fit demo data (preview only)', () => {
  it('fills two weeks with every state and leaves a program to try hand-logging on a rest-day Sunday', async () => {
    const repo = new LocalFitRepo(memoryKV(), memorySlipStore())
    expect(await seedFitDemo(repo, '2026-11-29')).toBeGreaterThan(5)
    const sessions = await repo.listSessions('2026-11-01', '2026-11-29')
    const sets = await repo.listSets(sessions.map((s) => s.id))
    const schedule = await repo.getSchedule()
    const templates = await repo.listTemplates()
    const since = planStart(templates, sessions)
    const kinds = new Set<string>()
    for (let d = new Date('2026-11-13T00:00:00Z'); d < new Date('2026-11-29T00:00:00Z'); d.setUTCDate(d.getUTCDate() + 1)) {
      const date = d.toISOString().slice(0, 10)
      const s = sessions.find((x) => x.date === date)
      kinds.add(dayStatus(date, '2026-11-29', schedule, s, s ? sets.filter((x) => x.sessionId === s.id) : [], since).kind)
    }
    expect([...kinds]).toEqual(expect.arrayContaining(['full', 'partial', 'missed', 'rest']))
    expect(sessions.some((s) => s.startedAt === null && s.endedAt !== null)).toBe(true) // บันทึกเองครบ
    expect(sessions.some((s) => s.startedAt === null && s.endedAt === null)).toBe(true) // บันทึกเองบางท่า
    expect(sessions.filter((s) => s.startedAt !== null).every((s) => s.endedAt !== null)).toBe(true) // ไม่มีการฝึกค้างเปิด
    expect(sessions.every((s) => s.date < '2026-11-29')).toBe(true)
    // เมื่อวาน (เสาร์ Leg) บันทึกเองไม่ครบ → จุดแดงค้าง 1
    expect(countsAsTrained(sessions.find((s) => s.date === '2026-11-28')!)).toBe(false)
    expect(badgeCount(templates, schedule, sessions, new Date('2026-11-29T03:00:00Z'))).toBe(1)
  })

  it('never overwrites a day that already has a session and adds nothing twice', async () => {
    const repo = new LocalFitRepo(memoryKV(), memorySlipStore())
    await applyDefaultPlan(repo)
    const push = (await repo.listTemplates()).find((x) => x.name === 'Push')!
    const mine = await repo.startSession({ date: '2026-11-26', templateId: push.id, plan: { name: 'Push', exercises: [] }, startedAt: '2026-11-26T11:00:00Z' })
    expect(await seedFitDemo(repo, '2026-11-29')).toBeGreaterThan(0)
    expect(await repo.listSessions('2026-11-26', '2026-11-26')).toEqual([mine])
    expect(await repo.listTemplates()).toHaveLength(3) // มีแผนอยู่แล้ว ไม่ใส่ซ้ำ
    const before = await repo.listSessions('2026-01-01', '2026-12-31')
    expect(await seedFitDemo(repo, '2026-11-29')).toBe(0)
    expect(await repo.listSessions('2026-01-01', '2026-12-31')).toEqual(before)
  })

  it('uses real dumbbell weights, and replaces only the old v1 sample days (all bodyweight) on upgrade', async () => {
    const repo = new LocalFitRepo(memoryKV(), memorySlipStore())
    await seedFitDemo(repo, '2026-11-29')
    const sessions = await repo.listSessions('2026-11-01', '2026-11-29')
    expect((await repo.listSets(sessions.map((s) => s.id))).every((x) => typeof x.weightG === 'number')).toBe(true)
    // จำลองข้อมูล v1: วันที่ทุกเซ็ตไม่ใช้ดัมเบล + เวลาตายตัว · และวันที่เจ้านายกดเองในเวลาอื่น
    const push = (await repo.listTemplates()).find((x) => x.name === 'Push')!
    const plan = { name: 'Push', exercises: [] }
    for (const s of sessions) await repo.deleteSession(s.id)
    const v1 = await repo.startSession({ date: '2026-11-26', templateId: push.id, plan, startedAt: '2026-11-26T11:00:00Z' })
    await repo.logSet({ sessionId: v1.id, exerciseId: 'e', setNo: 1, reps: 10, weightG: null, loggedAt: '2026-11-26T11:01:00Z', restUntil: null })
    const v1q = await repo.startSession({ date: '2026-11-28', templateId: push.id, plan, startedAt: null })
    await repo.logSet({ sessionId: v1q.id, exerciseId: 'e', setNo: 1, reps: 10, weightG: null, loggedAt: '2026-11-28T03:00:00.000Z', restUntil: null })
    const boss = await repo.startSession({ date: '2026-11-27', templateId: push.id, plan, startedAt: '2026-11-27T12:34:00Z' })
    await repo.logSet({ sessionId: boss.id, exerciseId: 'e', setNo: 1, reps: 10, weightG: null, loggedAt: '2026-11-27T12:35:00Z', restUntil: null })
    expect(await removeV1Demo(repo, '2026-11-29')).toBe(2)
    expect((await repo.listSessions('2026-11-01', '2026-11-29')).map((s) => s.id)).toEqual([boss.id])
  })
})
