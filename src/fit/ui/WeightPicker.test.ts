// @vitest-environment jsdom
import { createElement, useState } from 'react'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Grams } from '../types'
import { WeightPicker } from './WeightPicker'

afterEach(cleanup)

function Harness({ start, onWindowKey }: { start: Grams | null | undefined; onWindowKey?: () => void }) {
  const [v, setV] = useState(start)
  if (onWindowKey) window.onkeydown = onWindowKey
  return createElement('div', null,
    createElement(WeightPicker, { value: v, options: [2000, 4000, 8000, 12000], label: 'น้ำหนักเซ็ต 1', onPick: setV }),
    createElement('p', { 'data-testid': 'out' }, v === undefined ? 'none' : String(v)))
}

describe('WeightPicker (app-styled dropdown)', () => {
  it('opens an app panel listing weights + “no dumbbell”, marks the current one and picks on tap', () => {
    render(createElement(Harness, { start: 8000 }))
    const btn = screen.getByRole('button', { name: 'น้ำหนักเซ็ต 1: 8 กก.' })
    expect(btn.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(btn)
    const list = screen.getByRole('listbox', { name: 'น้ำหนักเซ็ต 1' })
    expect(list.parentElement).toBe(document.body) // ลอยเหนือแผ่น ไม่ถูกตัด
    const opts = within(list).getAllByRole('option')
    expect(opts.map((o) => o.textContent)).toEqual(['2 กก.', '4 กก.', '8 กก.', '12 กก.', 'ไม่ใช้ดัมเบล'])
    expect(opts[2].getAttribute('aria-selected')).toBe('true')
    fireEvent.click(opts[3])
    expect(screen.getByTestId('out').textContent).toBe('12000')
    expect(screen.queryByRole('listbox')).toBeNull()
  })

  it('shows a prompt when nothing is picked yet', () => {
    render(createElement(Harness, { start: undefined }))
    expect(screen.getByRole('button', { name: 'น้ำหนักเซ็ต 1: เลือกน้ำหนัก' }).className).toContain('unset')
  })

  it('works with arrow keys and Enter, and Esc closes only the panel (not the sheet behind)', () => {
    const windowKey = vi.fn()
    render(createElement(Harness, { start: 4000, onWindowKey: windowKey }))
    const btn = screen.getByRole('button', { name: /น้ำหนักเซ็ต 1/ })
    fireEvent.keyDown(btn, { key: 'ArrowDown' })
    expect(screen.getByRole('listbox')).toBeTruthy()
    fireEvent.keyDown(btn, { key: 'Escape' })
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(windowKey).not.toHaveBeenCalled()
    fireEvent.click(btn)
    fireEvent.keyDown(btn, { key: 'ArrowDown' }) // 4 → 8
    fireEvent.keyDown(btn, { key: 'Enter' })
    expect(screen.getByTestId('out').textContent).toBe('8000')
    window.onkeydown = null
  })

  it('closes when tapping outside without changing the value', () => {
    render(createElement(Harness, { start: 2000 }))
    fireEvent.click(screen.getByRole('button', { name: /น้ำหนักเซ็ต 1/ }))
    fireEvent.pointerDown(document.body)
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(screen.getByTestId('out').textContent).toBe('2000')
  })
})
