// @vitest-environment jsdom
// ไล่การใช้งานจริง: หน้าวันนี้ = ดูโปรแกรมอย่างเดียว · ปุ่มกลาง = หน้าฝึก
// เริ่มฝึก → เลือกน้ำหนัก + แตะจำนวนครั้ง → พัก (ติ๊กทุกวินาที) → หมดเวลาเสียงยาว → เซ็ตต่อไป → จบเอง
import { createElement } from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { memoryKV, memorySlipStore } from '../../data/localRepo'
import { AppProvider } from '../../ui/store'
import { LocalFitRepo } from '../localFitRepo'
import { snapshotPlan } from '../logic'
import { FitShell } from './FitShell'

const auth = { currentUser: async () => null, signIn: vi.fn(), signOut: vi.fn(), onChange: () => () => {} }
// จันทร์ 23 พ.ย. 2026 18:00 เวลาไทย → วัน Push
const MONDAY = new Date('2026-11-23T11:00:00Z')
type SoundWindow = Window & { __soundLog?: { name: string }[] }

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(MONDAY)
  location.hash = ''
  ;(window as SoundWindow).__soundLog = []
})
afterEach(() => { cleanup(); vi.useRealTimers(); delete (window as SoundWindow).__soundLog })

function show(repo = new LocalFitRepo(memoryKV(), memorySlipStore())) {
  render(createElement(AppProvider, { repo: {} as never, auth, user: { id: 'local', email: 'local@test.invalid' }, children: createElement(FitShell, { repo }) }))
  return repo
}
const sounds = () => ((window as SoundWindow).__soundLog ?? []).map((s) => s.name)
const center = () => screen.getByRole('button', { name: /\(หน้าฝึก\)/ })

describe('today = program only, centre button = workout', () => {
  it('shows today’s program with image slots and no logging controls', async () => {
    show()
    fireEvent.click(await screen.findByRole('button', { name: 'ใช้แผน Push / Pull / Leg' }))
    expect(await screen.findByRole('heading', { name: 'Push' })).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Incline Dumbbell Bench Press (อกบน)' })).toBeTruthy()
    expect(screen.getAllByRole('img', { name: /ยังไม่มีรูปท่า/ }).length).toBe(4)
    expect(screen.queryByRole('button', { name: /บันทึกเซ็ต/ })).toBeNull()
    expect(screen.queryByRole('button', { name: /^เริ่มฝึก$/ })).toBeNull() // เริ่มฝึกได้จากปุ่มกลางเท่านั้น
    expect(center().getAttribute('aria-label')).toBe('เริ่มฝึก (หน้าฝึก)')
    expect(screen.getByRole('list', { name: 'โปรแกรมสัปดาห์นี้' })).toBeTruthy()
  })

  it('starts from the centre button, logs a set, counts the rest down with ticks and moves on', async () => {
    const repo = show()
    fireEvent.click(await screen.findByRole('button', { name: 'ใช้แผน Push / Pull / Leg' }))
    await screen.findByRole('heading', { name: 'Push' })
    fireEvent.click(center())
    const work = await screen.findByRole('dialog', { name: 'หน้าฝึก' })
    expect(within(work).getByRole('heading', { name: 'Incline Dumbbell Bench Press (อกบน)' })).toBeTruthy()
    expect(within(work).getByText('เลือกน้ำหนักก่อน แล้วแตะจำนวนครั้ง')).toBeTruthy()
    expect((within(work).getByRole('button', { name: '10 ครั้ง' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(within(work).getByRole('button', { name: '12 กิโลกรัม' }))
    fireEvent.click(within(work).getByRole('button', { name: '10 ครั้ง' }))

    expect(await within(work).findByRole('timer', { name: 'พักเหลือ 120 วินาที' })).toBeTruthy()
    expect(within(work).getByText('พักระหว่างเซ็ต')).toBeTruthy()
    expect(within(work).getByText('เซ็ตต่อไป')).toBeTruthy()
    expect(within(work).getByRole('img', { name: /ยังไม่มีรูปท่า Incline Dumbbell Bench Press/ })).toBeTruthy() // รูปท่าต่อไปใหญ่ (ยังไม่มีรูป)
    const [session] = await repo.listSessions('2026-11-23', '2026-11-23')
    expect((await repo.listSets([session.id]))[0]).toMatchObject({ setNo: 1, reps: 10, weightG: 12000, restUntil: new Date(MONDAY.getTime() + 120_000).toISOString() })

    // เสียงทุกวินาที: เดินไป 2 วิ → ติ๊ก
    act(() => { vi.setSystemTime(new Date(MONDAY.getTime() + 2_100)) })
    await waitFor(() => expect(sounds()).toContain('tick'), { timeout: 2000 })
    // 3 วิสุดท้าย → ติ๊กเสียงสูง · หมดเวลา → เสียงยาว แล้วขึ้นเซ็ต 2 พร้อมน้ำหนักเดิม
    act(() => { vi.setSystemTime(new Date(MONDAY.getTime() + 117_500)) })
    await waitFor(() => expect(sounds()).toContain('tickHi'), { timeout: 2000 })
    act(() => { vi.setSystemTime(new Date(MONDAY.getTime() + 120_200)) })
    await waitFor(() => expect(sounds()).toContain('rest'), { timeout: 2000 })
    expect(await within(work).findByText('เซ็ต 2')).toBeTruthy()
    expect(within(work).getByRole('button', { name: '12 กิโลกรัม' }).getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(within(work).getByRole('button', { name: '9 ครั้ง' }))
    expect(await within(work).findByRole('timer')).toBeTruthy()
    // ข้ามพัก → กลับมาเซ็ต 3 และแก้เซ็ตที่ทำแล้วได้
    fireEvent.click(within(work).getByRole('button', { name: 'พร้อมแล้ว · ข้ามพัก' }))
    expect(await within(work).findByText('เซ็ต 3')).toBeTruthy()
    fireEvent.click(within(work).getByRole('button', { name: 'แก้เซ็ต 2: 12 กก. 9 ครั้ง' }))
    fireEvent.click(within(await screen.findByRole('dialog', { name: /เซ็ต 2\/4/ })).getByRole('button', { name: '10 ครั้ง' }))
    await waitFor(async () => expect((await repo.listSets([session.id])).find((s) => s.setNo === 2)?.reps).toBe(10))

    // ปิดหน้าฝึก → หน้าวันนี้ยังเป็นโปรแกรมล้วน ไม่มีสถานะการฝึก · ปุ่มกลางเป็น "ฝึกต่อ"
    fireEvent.click(within(work).getByRole('button', { name: 'ปิดหน้าฝึก' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'หน้าฝึก' })).toBeNull())
    const page = document.querySelector('main') as HTMLElement
    expect(within(page).getByRole('heading', { name: 'Push' })).toBeTruthy()
    expect(within(page).queryByText(/กำลังฝึก|เล่นไป|ทำแล้ว|เซ็ต 2\//)).toBeNull()
    expect(center().getAttribute('aria-label')).toBe('ฝึกต่อ (หน้าฝึก)')
  })

  it('ends by itself when the rest after the last set runs out and shows the summary', async () => {
    const repo = new LocalFitRepo(memoryKV(), memorySlipStore())
    const t = await repo.saveTemplate({ name: 'Mini', sort: 0 })
    const e = await repo.saveExercise({ templateId: t.id, name: 'Curl', sort: 0, sets: 1, repsMin: 10, repsMax: 12, perSide: false, weightG: 8000, restSec: 60, note: null, videoUrl: null, imageStartPath: null, imageEndPath: null })
    await repo.setScheduleDay(1, t.id)
    await repo.startSession({ date: '2026-11-23', templateId: t.id, plan: snapshotPlan(t, [e]), startedAt: new Date(MONDAY.getTime() - 300_000).toISOString() })
    show(repo)
    await screen.findByRole('heading', { name: 'Mini' })
    fireEvent.click(center())
    const work = await screen.findByRole('dialog', { name: 'หน้าฝึก' })
    fireEvent.click(within(work).getByRole('button', { name: '12 ครั้ง' }))
    expect(await within(work).findByText('พักสุดท้าย · หมดเวลา = จบการฝึก')).toBeTruthy()
    act(() => { vi.setSystemTime(new Date(MONDAY.getTime() + 61_000)) })
    expect(await within(work).findByRole('heading', { name: 'ครบตามแผน เก่งมาก!' }, { timeout: 3000 })).toBeTruthy()
    expect((await repo.listSessions('2026-11-23', '2026-11-23'))[0].endedAt).toBe(new Date(MONDAY.getTime() + 60_000).toISOString())
    expect(within(work).getAllByText('6:00').length).toBeGreaterThan(0) // เริ่ม 5 นาทีก่อน + พักสุดท้าย 1 นาที
  })

  it('changing today’s template on Today only chooses it — the centre button starts it', async () => {
    const repo = show()
    fireEvent.click(await screen.findByRole('button', { name: 'ใช้แผน Push / Pull / Leg' }))
    await screen.findByRole('heading', { name: 'Push' })
    fireEvent.click(screen.getByRole('button', { name: /เปลี่ยนชุดของวันนี้/ }))
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'เลือกชุดที่จะเล่นวันนี้' })).getByRole('button', { name: /^Leg/ }))
    expect(await screen.findByRole('heading', { name: 'Leg' })).toBeTruthy()
    expect(screen.getByText(/เล่นแทน \(แผนเดิม: Push\)/)).toBeTruthy()
    expect(await repo.listSessions('2026-11-23', '2026-11-23')).toEqual([]) // ยังไม่เริ่มฝึก
    fireEvent.click(center())
    const work = await screen.findByRole('dialog', { name: 'หน้าฝึก' })
    expect(within(work).getByRole('heading', { name: 'Goblet Squat' })).toBeTruthy()
    const [s] = await repo.listSessions('2026-11-23', '2026-11-23')
    expect(s.plan.name).toBe('Leg')
    expect((await repo.getSchedule())[1]).not.toBeNull()
  })

  it('on a rest day the centre button asks which template to make up, without touching the week', async () => {
    vi.setSystemTime(new Date('2026-11-25T11:00:00Z')) // พุธ = วันพัก
    const repo = show()
    fireEvent.click(await screen.findByRole('button', { name: 'ใช้แผน Push / Pull / Leg' }))
    expect(await screen.findByRole('heading', { name: 'วันพัก' })).toBeTruthy()
    fireEvent.click(center())
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'เลือกชุดที่จะเล่นวันนี้' })).getByRole('button', { name: /^Pull/ }))
    const work = await screen.findByRole('dialog', { name: 'หน้าฝึก' })
    expect(within(work).getByText('Pull')).toBeTruthy()
    expect((await repo.getSchedule())[3]).toBeNull()
  })
})
