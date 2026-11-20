// @vitest-environment jsdom
// ไล่การใช้งานจริงในยิม: ใส่แผน → เริ่มฝึก → บันทึกเซ็ต (เลือกน้ำหนัก + แตะจำนวนครั้ง) → พัก → จบเองเมื่อพักสุดท้ายหมด
import { createElement } from 'react'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { memoryKV, memorySlipStore } from '../../data/localRepo'
import { AppProvider } from '../../ui/store'
import { LocalFitRepo } from '../localFitRepo'
import { snapshotPlan } from '../logic'
import { FitShell } from './FitShell'

const auth = { currentUser: async () => null, signIn: vi.fn(), signOut: vi.fn(), onChange: () => () => {} }
// จันทร์ 23 พ.ย. 2026 18:00 เวลาไทย → วัน Push
const MONDAY = new Date('2026-11-23T11:00:00Z')

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(MONDAY)
  location.hash = ''
})
afterEach(() => { cleanup(); vi.useRealTimers() })

function show(repo = new LocalFitRepo(memoryKV(), memorySlipStore())) {
  render(createElement(AppProvider, { repo: {} as never, auth, user: { id: 'local', email: 'local@test.invalid' }, children: createElement(FitShell, { repo }) }))
  return repo
}

describe('fit mode flow', () => {
  it('loads the boss plan and opens Monday as Push with a start button', async () => {
    show()
    fireEvent.click(await screen.findByRole('button', { name: 'ใช้แผน Push / Pull / Leg' }))
    expect(await screen.findByRole('heading', { name: 'Push' })).toBeTruthy()
    expect(screen.getByText('Incline Dumbbell Bench Press (อกบน)')).toBeTruthy()
    expect(screen.getByRole('button', { name: /เริ่มฝึก/ })).toBeTruthy()
    // ช่องรูปท่าเว้นไว้รอรูปจากเดซี่
    expect(screen.getAllByRole('img', { name: /ยังไม่มีรูปท่า/ }).length).toBe(4)
  })

  it('logs a set in two taps the first time, starts the rest timer and remembers the weight', async () => {
    const repo = show()
    fireEvent.click(await screen.findByRole('button', { name: 'ใช้แผน Push / Pull / Leg' }))
    fireEvent.click(await screen.findByRole('button', { name: /เริ่มฝึก/ }))
    const bench = await screen.findByRole('group', { name: 'เซ็ตของ Incline Dumbbell Bench Press (อกบน)' })
    fireEvent.click(within(bench).getByRole('button', { name: 'บันทึกเซ็ต 1' }))
    const dialog = await screen.findByRole('dialog')
    // ยังไม่รู้น้ำหนัก → ต้องเลือกก่อน ปุ่มจำนวนครั้งยังกดไม่ได้
    expect(within(dialog).getByText('เลือกน้ำหนักก่อน แล้วแตะจำนวนครั้ง')).toBeTruthy()
    expect((within(dialog).getByRole('button', { name: '10 ครั้ง' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(within(dialog).getByRole('button', { name: '12 กิโลกรัม' }))
    fireEvent.click(within(dialog).getByRole('button', { name: '10 ครั้ง' }))
    expect(await within(bench).findByRole('button', { name: /เซ็ต 1: 12 กก. 10 ครั้ง/ })).toBeTruthy()
    const timer = await screen.findByRole('timer')
    expect(within(timer).getByText('2:00')).toBeTruthy()
    expect(within(timer).getByText(/ต่อไป: Incline Dumbbell Bench Press \(อกบน\) เซ็ต 2/)).toBeTruthy()
    const [session] = await repo.listSessions('2026-11-23', '2026-11-23')
    const [saved] = await repo.listSets([session.id])
    expect(saved).toMatchObject({ setNo: 1, reps: 10, weightG: 12000, loggedAt: MONDAY.toISOString(), restUntil: new Date(MONDAY.getTime() + 120_000).toISOString() })

    // เซ็ตต่อไป: น้ำหนักเลือกไว้ให้แล้ว แตะจำนวนครั้งทีเดียวจบ
    fireEvent.click(within(bench).getByRole('button', { name: 'บันทึกเซ็ต 2' }))
    const second = await screen.findByRole('dialog')
    expect(within(second).getByRole('button', { name: '12 กิโลกรัม' }).getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(within(second).getByRole('button', { name: '9 ครั้ง' }))
    expect(await within(bench).findByRole('button', { name: /เซ็ต 2: 12 กก. 9 ครั้ง/ })).toBeTruthy()

    // ข้ามพัก
    fireEvent.click(within(await screen.findByRole('timer')).getByRole('button', { name: 'ข้าม' }))
    await waitFor(() => expect(screen.queryByRole('timer')).toBeNull())
  })

  it('ends the workout by itself when the rest after the last set runs out (rest included)', async () => {
    const repo = new LocalFitRepo(memoryKV(), memorySlipStore())
    const t = await repo.saveTemplate({ name: 'Mini', sort: 0 })
    const e = await repo.saveExercise({ templateId: t.id, name: 'Curl', sort: 0, sets: 1, repsMin: 10, repsMax: 12, perSide: false, weightG: 8000, restSec: 60, note: null, videoUrl: null, imageStartPath: null, imageEndPath: null })
    await repo.setScheduleDay(1, t.id)
    const s = await repo.startSession({ date: '2026-11-23', templateId: t.id, plan: snapshotPlan(t, [e]), startedAt: new Date(MONDAY.getTime() - 300_000).toISOString() })
    show(repo)
    const group = await screen.findByRole('group', { name: 'เซ็ตของ Curl' })
    fireEvent.click(within(group).getByRole('button', { name: 'บันทึกเซ็ต 1' }))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: '12 ครั้ง' }))
    expect(within(await screen.findByRole('timer')).getByText('พักสุดท้าย')).toBeTruthy()
    vi.setSystemTime(new Date(MONDAY.getTime() + 61_000))
    await waitFor(async () => expect((await repo.listSessions('2026-11-23', '2026-11-23'))[0].endedAt).toBe(new Date(MONDAY.getTime() + 60_000).toISOString()), { timeout: 3000 })
    expect(await screen.findByText('ครบตามแผน')).toBeTruthy()
    expect(screen.getByText('6:00')).toBeTruthy() // เริ่ม 5 นาทีก่อน + พักสุดท้าย 1 นาที
    expect(s.id).toBeTruthy()
  })

  it('offers a make-up workout on a rest day without touching the weekly schedule', async () => {
    vi.setSystemTime(new Date('2026-11-25T11:00:00Z')) // พุธ = วันพัก
    const repo = show()
    fireEvent.click(await screen.findByRole('button', { name: 'ใช้แผน Push / Pull / Leg' }))
    expect(await screen.findByRole('heading', { name: 'วันพัก' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /ฝึกชดเชย/ }))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: /^Pull/ }))
    expect(await screen.findByRole('heading', { name: 'Pull' })).toBeTruthy()
    expect(screen.getByText('เล่นแทน/ชดเชย')).toBeTruthy()
    expect((await repo.getSchedule())[3]).toBeNull()
  })
})
