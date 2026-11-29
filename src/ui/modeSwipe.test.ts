// @vitest-environment jsdom
// ปัดทั้งจอสลับโหมด (เจ้านายเคาะ 29 พ.ย.): ลากนิ้วขวา→ซ้าย = ไปฟิตยัง? · ซ้าย→ขวา = กลับรวยยัง? · สุดขอบไม่มีอะไร
import { createElement } from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LocalRepo, memoryKV, memorySlipStore } from '../data/localRepo'
import { LocalFitRepo } from '../fit/localFitRepo'
import { Shell } from './App'
import { blocksModeSwipe, MAX_MS, MIN_DX, modeAfterSwipe, swipeDirection } from './modeSwipe'
import { AppProvider } from './store'

const p = (x: number, y = 300, t = 0) => ({ x, y, t })

describe('swipeDirection', () => {
  it('reads a quick horizontal flick in either direction', () => {
    expect(swipeDirection(p(300), p(300 - MIN_DX, 310, 200))).toBe('left')
    expect(swipeDirection(p(50), p(50 + MIN_DX + 40, 290, 300))).toBe('right')
  })
  it('ignores taps, short drags, slow drags and mostly-vertical scrolls', () => {
    expect(swipeDirection(p(200), p(205, 300, 80))).toBeNull()
    expect(swipeDirection(p(300), p(300 - MIN_DX + 1, 300, 100))).toBeNull()
    expect(swipeDirection(p(300), p(100, 300, MAX_MS + 1))).toBeNull()
    expect(swipeDirection(p(300, 100), p(200, 400, 300))).toBeNull() // เลื่อนจอลงเฉียงๆ
  })
})

describe('modeAfterSwipe', () => {
  it('money ⇄ fit, nothing past either edge', () => {
    expect(modeAfterSwipe('money', 'left')).toBe('fit')
    expect(modeAfterSwipe('fit', 'right')).toBe('money')
    expect(modeAfterSwipe('money', 'right')).toBeNull()
    expect(modeAfterSwipe('fit', 'left')).toBeNull()
  })
})

describe('blocksModeSwipe', () => {
  afterEach(() => { document.body.innerHTML = '' })
  it('does not steal swipes from inputs, swipe-to-delete rows, horizontal strips or open sheets', () => {
    document.body.innerHTML = '<main><p id="plain">x</p><input id="in"><div class="swipe"><span id="row">r</span></div><div id="strip" style="overflow-x:auto"><b id="chip">c</b></div></main>'
    const strip = document.getElementById('strip')!
    Object.defineProperty(strip, 'scrollWidth', { value: 800 })
    Object.defineProperty(strip, 'clientWidth', { value: 300 })
    expect(blocksModeSwipe(document.getElementById('plain'))).toBe(false)
    expect(blocksModeSwipe(document.getElementById('in'))).toBe(true)
    expect(blocksModeSwipe(document.getElementById('row'))).toBe(true)
    expect(blocksModeSwipe(document.getElementById('chip'))).toBe(true)
    expect(blocksModeSwipe(null)).toBe(false)
    document.body.insertAdjacentHTML('beforeend', '<div role="dialog">sheet</div>')
    expect(blocksModeSwipe(document.getElementById('plain'))).toBe(true)
  })
})

describe('swiping the whole app', () => {
  const auth = { currentUser: async () => null, signIn: vi.fn(), signOut: vi.fn(), onChange: () => () => {} }
  beforeEach(() => { try { localStorage.clear() } catch { /* ไม่มี storage */ } location.hash = '' })
  afterEach(() => { cleanup(); try { localStorage.clear() } catch { /* ไม่มี storage */ } location.hash = '' })

  function show(ready = true) {
    const repo = new LocalRepo(memoryKV(), memorySlipStore())
    const fit = new LocalFitRepo(memoryKV(), memorySlipStore())
    fit.isReady = async () => ready
    render(createElement(AppProvider, { repo, auth, user: { id: 'local', email: 'local@test.invalid' }, children: createElement(Shell, { backend: { repo, auth, fit } }) }))
  }
  const swipe = (el: Element, fromX: number, toX: number) => {
    fireEvent.touchStart(el, { touches: [{ clientX: fromX, clientY: 400 }] })
    fireEvent.touchEnd(el, { touches: [], changedTouches: [{ clientX: toX, clientY: 405 }] })
  }

  it('right→left goes to fit, left→right comes back, and the edges do nothing', async () => {
    show()
    await screen.findByRole('group', { name: 'สลับโหมด' })
    const money = screen.getByRole('navigation', { name: 'เมนู' })
    swipe(money, 100, 300) // ซ้าย→ขวาตอนอยู่รวยยัง? = สุดขอบ
    expect(screen.getByRole('navigation', { name: 'เมนู' })).toBeTruthy()
    swipe(money, 320, 80)
    const fitNav = await screen.findByRole('navigation', { name: 'เมนูฟิต' })
    expect(document.querySelector('.app')?.getAttribute('data-enter')).toBe('r')
    swipe(fitNav, 320, 80) // ขวา→ซ้ายตอนอยู่ฟิตยัง? = สุดขอบ
    expect(screen.getByRole('navigation', { name: 'เมนูฟิต' })).toBeTruthy()
    swipe(fitNav, 60, 320)
    expect(await screen.findByRole('navigation', { name: 'เมนู' })).toBeTruthy()
    expect(document.querySelector('.app')?.getAttribute('data-enter')).toBe('l')
  })

  it('does nothing while fit mode is unavailable', async () => {
    show(false)
    const money = await screen.findByRole('navigation', { name: 'เมนู' })
    await waitFor(() => expect(screen.queryByRole('group', { name: 'สลับโหมด' })).toBeNull())
    swipe(money, 320, 80)
    expect(screen.queryByRole('navigation', { name: 'เมนูฟิต' })).toBeNull()
  })
})
