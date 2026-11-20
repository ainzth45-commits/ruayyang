// @vitest-environment jsdom
// เอาโค้ดขึ้นก่อนฐานข้อมูล: ถ้ายังไม่มีตารางโหมดฟิต ต้องไม่มีสวิตช์โหมด และไม่เข้าโหมดฟิตแม้ URL ชี้ไป
import { createElement } from 'react'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { LocalRepo, memoryKV, memorySlipStore } from '../data/localRepo'
import { LocalFitRepo } from '../fit/localFitRepo'
import { AppProvider } from './store'
import { Shell } from './App'

const auth = { currentUser: async () => null, signIn: vi.fn(), signOut: vi.fn(), onChange: () => () => {} }
afterEach(() => { cleanup(); location.hash = '' })

function show(ready: boolean) {
  const repo = new LocalRepo(memoryKV(), memorySlipStore())
  const fit = new LocalFitRepo(memoryKV(), memorySlipStore())
  fit.isReady = async () => ready
  const backend = { repo, auth, fit }
  render(createElement(AppProvider, { repo, auth, user: { id: 'local', email: 'local@test.invalid' }, children: createElement(Shell, { backend }) }))
}

describe('fit mode gate', () => {
  it('hides the mode switch and stays in money mode when the fit tables are missing', async () => {
    location.hash = '#fit-today'
    show(false)
    expect(await screen.findByRole('navigation', { name: 'เมนู' })).toBeTruthy()
    await waitFor(() => expect(screen.queryByRole('group', { name: 'สลับโหมด' })).toBeNull())
    expect(screen.queryByRole('navigation', { name: 'เมนูฟิต' })).toBeNull()
  })

  it('shows the switch by itself once the fit tables exist', async () => {
    show(true)
    expect(await screen.findByRole('group', { name: 'สลับโหมด' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'โหมดฟิต' })).toBeTruthy()
  })
})
