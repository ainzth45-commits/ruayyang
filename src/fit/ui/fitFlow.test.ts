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
  it('shows today’s program with image slots and no workout controls (only “log as done” per exercise)', async () => {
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

describe('log exercises played during the day without starting (boss 29 Nov)', () => {
  const card = (name: string) => screen.getByRole('heading', { name }).closest('article') as HTMLElement

  async function pushDay() {
    const repo = show()
    fireEvent.click(await screen.findByRole('button', { name: 'ใช้แผน Push / Pull / Leg' }))
    await screen.findByRole('heading', { name: 'Push' })
    return repo
  }

  it('logs one exercise with no timer, keeps the badge, then the centre button starts the rest', async () => {
    const repo = await pushDay()
    const bench = 'Incline Dumbbell Bench Press (อกบน)'
    fireEvent.click(within(card(bench)).getByRole('button', { name: 'บันทึกว่าเล่นแล้ว' }))
    const sheet = await screen.findByRole('dialog', { name: /บันทึกว่าเล่นแล้ว/ })
    const rows = within(sheet).getAllByRole('listitem')
    expect(rows.length).toBeGreaterThan(1)
    // แผนยังไม่ได้ตั้งน้ำหนัก + ยังไม่มีประวัติ → ต้องเลือกน้ำหนักก่อน (ไม่เดาเป็น "ไม่ใช้ดัมเบล")
    // ช่องติ๊กต้องไม่ใช้คลาส .box (ชนกับกล่องตัวเลขฝั่งเงิน ทำให้ช่องใหญ่ ติ๊กเยื้อง — เจ้านายเจอ 29 พ.ย.)
    expect(sheet.querySelector('.box')).toBeNull()
    expect(sheet.querySelectorAll('.fit-quick-check')).toHaveLength(rows.length)
    const save = within(sheet).getByRole('button', { name: 'เลือกน้ำหนักก่อน' }) as HTMLButtonElement
    expect(save.disabled).toBe(true)
    expect(within(rows[0]).getByRole('button', { name: 'น้ำหนักเซ็ต 1: เลือกน้ำหนัก' })).toBeTruthy()
    expect(sheet.querySelector('select')).toBeNull() // ไม่ใช้เมนูของระบบ (แต่งไม่ได้)
    // เลือกเซ็ตแรก 12 กก. จากแผงของแอป → เซ็ตที่เหลือตาม · ปรับเซ็ตแรกเพิ่ม 1 ครั้ง แล้วบันทึกทุกเซ็ต
    fireEvent.click(within(rows[0]).getByRole('button', { name: /^น้ำหนักเซ็ต 1/ }))
    fireEvent.click(within(screen.getByRole('listbox', { name: 'น้ำหนักเซ็ต 1' })).getByRole('option', { name: '12 กก.' }))
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(within(rows[rows.length - 1]).getByRole('button', { name: `น้ำหนักเซ็ต ${rows.length}: 12 กก.` })).toBeTruthy()
    fireEvent.click(within(rows[0]).getByRole('button', { name: 'เพิ่มจำนวนครั้ง' }))
    fireEvent.click(within(sheet).getByRole('button', { name: `บันทึก ${rows.length} เซ็ต` }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: /บันทึกว่าเล่นแล้ว/ })).toBeNull())

    const [s] = await repo.listSessions('2026-11-23', '2026-11-23')
    expect(s).toMatchObject({ startedAt: null, endedAt: null, templateId: expect.any(String) })
    const sets = await repo.listSets([s.id])
    expect(sets).toHaveLength(rows.length)
    expect(sets.every((x) => x.restUntil === null && x.weightG === 12000)).toBe(true)
    expect(within(card(bench)).getByText(/เล่นครบแล้ว/)).toBeTruthy()
    expect(screen.getByText(/บันทึกเองแล้ว \d+\/\d+ เซ็ต · กดเริ่มฝึกเพื่อเล่นท่าที่เหลือ/)).toBeTruthy()
    expect(center().getAttribute('aria-label')).toBe('เริ่มฝึก (หน้าฝึก)') // ยังไม่ครบ → ยังเป็นเริ่มฝึก

    // เริ่มฝึกตอนนี้ → จับเวลา ข้ามท่าที่เล่นแล้ว ไปท่าที่ 2
    fireEvent.click(center())
    const work = await screen.findByRole('dialog', { name: 'หน้าฝึก' })
    expect(within(work).queryByRole('heading', { name: bench })).toBeNull()
    const [started] = await repo.listSessions('2026-11-23', '2026-11-23')
    expect(started.startedAt).toBe(MONDAY.toISOString())
    expect(started.id).toBe(s.id)
    expect(screen.queryByRole('button', { name: 'บันทึกว่าเล่นแล้ว' })).toBeNull() // กำลังฝึก = บันทึกในหน้าฝึก
  })

  it('logging every exercise completes the day; untick everything removes the day again', async () => {
    const repo = await pushDay()
    const names = screen.getAllByRole('article').map((a) => within(a).getByRole('heading').getAttribute('aria-label')!)
    for (const name of names) {
      fireEvent.click(within(card(name)).getByRole('button', { name: /บันทึกว่าเล่นแล้ว|แก้ที่บันทึกไว้/ }))
      const sheet = await screen.findByRole('dialog', { name: /บันทึกว่าเล่นแล้ว/ })
      fireEvent.click(within(sheet).getByRole('button', { name: /^น้ำหนักเซ็ต 1/ }))
      fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: 'ไม่ใช้ดัมเบล' }))
      fireEvent.click(within(sheet).getByRole('button', { name: /^บันทึก \d+ เซ็ต$/ }))
      await waitFor(() => expect(screen.queryByRole('dialog', { name: /บันทึกว่าเล่นแล้ว/ })).toBeNull())
    }
    const [done] = await repo.listSessions('2026-11-23', '2026-11-23')
    expect(done).toMatchObject({ startedAt: null, endedAt: MONDAY.toISOString() })
    expect(await screen.findByText('บันทึกเองครบทุกท่าแล้ว เก่งมาก!')).toBeTruthy()
    expect(center().getAttribute('aria-label')).toBe('สรุปวันนี้ (หน้าฝึก)')
    expect(sounds()).toContain('kaching')

    // เอาติ๊กเซ็ตหนึ่งออกจากท่าแรก → กลับเป็นไม่ครบ (จุดแดงกลับมา)
    fireEvent.click(within(card(names[0])).getByRole('button', { name: 'แก้ที่บันทึกไว้' }))
    let sheet = await screen.findByRole('dialog', { name: /บันทึกว่าเล่นแล้ว/ })
    fireEvent.click(within(sheet).getByRole('button', { name: 'เซ็ต 1 เล่นแล้ว' }))
    fireEvent.click(within(sheet).getByRole('button', { name: /^บันทึก \d+ เซ็ต$/ }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: /บันทึกว่าเล่นแล้ว/ })).toBeNull())
    expect((await repo.listSessions('2026-11-23', '2026-11-23'))[0].endedAt).toBeNull()

    // เอาออกทุกท่า → ไม่มีการฝึกวันนี้เลย (เปลี่ยนชุดได้อีก)
    for (const name of names) {
      fireEvent.click(within(card(name)).getByRole('button', { name: 'แก้ที่บันทึกไว้' }))
      sheet = await screen.findByRole('dialog', { name: /บันทึกว่าเล่นแล้ว/ })
      for (const b of within(sheet).getAllByRole('button', { name: /เซ็ต \d+ เล่นแล้ว/ })) if (b.getAttribute('aria-pressed') === 'true') fireEvent.click(b)
      fireEvent.click(within(sheet).getByRole('button', { name: 'ลบที่บันทึกไว้' }))
      await waitFor(() => expect(screen.queryByRole('dialog', { name: /บันทึกว่าเล่นแล้ว/ })).toBeNull())
    }
    expect(await repo.listSessions('2026-11-23', '2026-11-23')).toEqual([])
    expect(await screen.findByRole('button', { name: /เปลี่ยนชุดของวันนี้/ })).toBeTruthy()
  })

})
