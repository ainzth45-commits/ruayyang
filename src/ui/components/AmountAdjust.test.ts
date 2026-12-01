// @vitest-environment jsdom
import { createElement } from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { LocalRepo, memoryKV, memorySlipStore } from '../../data/localRepo'
import type { Auth } from '../../data/repo'
import { AppProvider } from '../store'
import { EntrySheet } from './EntrySheet'

const auth: Auth = {
  currentUser: async () => null,
  signIn: async () => ({ id: 'local', email: 'test@example.invalid' }),
  signOut: async () => {},
  onChange: () => () => {},
}
afterEach(() => { cleanup(); vi.restoreAllMocks() })

async function setup() {
  const repo = new LocalRepo(memoryKV(), memorySlipStore())
  const item = await repo.saveItem({ name: 'ค่าไฟ', kind: 'expense', defaultAmount: 100_000, isEstimate: false, startMonth: '2026-11', endMonth: null, sort: 0, archived: false })
  await repo.insertEntriesIfAbsent([{ itemId: item.id, month: '2026-11', amount: 100_000, paid: false, note: null }])
  const entry = (await repo.listEntries('2026-11', '2026-11'))[0]
  const onClose = vi.fn()
  render(createElement(AppProvider, { repo, auth, user: { id: 'local', email: 'test@example.invalid' }, children: createElement(EntrySheet, { entry, item, onClose }) }))
  return { repo, entry, onClose }
}

const amount = () => screen.getByLabelText('ยอด') as HTMLInputElement
const delta = () => screen.getByLabelText('จำนวนที่เพิ่มหรือลด') as HTMLInputElement
const plus = () => screen.getByRole('button', { name: 'บวกเพิ่มจากยอดเดิม' }) as HTMLButtonElement
const minus = () => screen.getByRole('button', { name: 'ลบออกจากยอดเดิม' }) as HTMLButtonElement

describe('+/− on the monthly amount', () => {
  it('adds then subtracts from the current amount, shows the working, and saves the result', async () => {
    const { repo, entry, onClose } = await setup()
    expect(plus().disabled).toBe(true) // ยังไม่ใส่จำนวน
    fireEvent.change(delta(), { target: { value: '250.50' } })
    fireEvent.click(plus())
    expect(amount().value).toBe('1,250.50')
    expect(delta().value).toBe('')
    expect(screen.getByRole('status').textContent).toBe('1,000.00 + 250.50 = 1,250.50')
    fireEvent.change(delta(), { target: { value: '50.50' } })
    fireEvent.click(minus())
    expect(amount().value).toBe('1,200.00')
    expect(screen.getByRole('status').textContent).toBe('1,250.50 − 50.50 = 1,200.00')
    // ปุ่มบันทึกอยู่แถบล่างที่ตรึงไว้ (นอกพื้นที่เลื่อน) เหมือน + รายจ่ายรายวัน — แนบสลิปแล้วไม่ต้องเลื่อนหา
    const save = screen.getByRole('button', { name: 'บันทึก' })
    expect(save.closest('.sheet-footer')).toBeTruthy()
    expect(save.closest('.sheet-body')).toBeNull()
    expect(screen.getByRole('button', { name: 'เอาออกจากเดือนนี้' }).closest('.sheet-body')).toBeTruthy()
    fireEvent.click(save)
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect((await repo.listEntries('2026-11', '2026-11')).find((e) => e.id === entry.id)?.amount).toBe(120_000)
  })

  it('refuses to go below zero and keeps the old amount', async () => {
    await setup()
    fireEvent.change(delta(), { target: { value: '1000.01' } })
    fireEvent.click(minus())
    expect(amount().value).toBe('1,000.00')
    expect(screen.getByRole('alert').textContent).toContain('ติดลบ')
    expect(delta().value).toBe('1000.01')
  })

  it('cannot adjust while the typed amount is invalid', async () => {
    await setup()
    fireEvent.change(amount(), { target: { value: '12,34' } })
    fireEvent.change(delta(), { target: { value: '10' } })
    expect(plus().disabled).toBe(true)
    expect(minus().disabled).toBe(true)
  })
})
