// ปัดซ้าย/ขวาทั้งจอเพื่อสลับโหมด รวยยัง? ⇄ ฟิตยัง? (เจ้านายสั่ง 29 พ.ย. 2026)
// เรียงแบบหน้าโฮม iPhone: รวยยัง? อยู่ซ้าย · ฟิตยัง? อยู่ขวา
//   ลากนิ้วขวา→ซ้าย ('left') = ไปฟิตยัง? · ลากซ้าย→ขวา ('right') = กลับรวยยัง? · สุดขอบแล้วไม่มีอะไร
import { useEffect, useRef } from 'react'
import type { AppMode } from './components/Brandbar'

export interface TouchPoint { x: number; y: number; t: number }
export type SwipeDir = 'left' | 'right'

/** ต้องลากแนวนอนอย่างน้อยเท่านี้ (px) และเร็วกว่านี้ (ms) ถึงนับว่าปัด — กันแตะ/เลื่อนจอเฉียงๆ */
export const MIN_DX = 70
export const MAX_MS = 800
/** แนวนอนต้องมากกว่าแนวตั้งกี่เท่า (เลื่อนจอขึ้นลงแล้วเบี้ยว ไม่นับ) */
export const AXIS_RATIO = 1.8

export function swipeDirection(a: TouchPoint, b: TouchPoint): SwipeDir | null {
  const dx = b.x - a.x
  const dy = b.y - a.y
  if (b.t - a.t > MAX_MS) return null
  if (Math.abs(dx) < MIN_DX) return null
  if (Math.abs(dx) < Math.abs(dy) * AXIS_RATIO) return null
  return dx < 0 ? 'left' : 'right'
}

/** โหมดถัดไปตามทิศปัด (null = สุดขอบ/ไม่เปลี่ยน) */
export function modeAfterSwipe(mode: AppMode, dir: SwipeDir): AppMode | null {
  if (mode === 'money' && dir === 'left') return 'fit'
  if (mode === 'fit' && dir === 'right') return 'money'
  return null
}

/**
 * จุดที่เริ่มแตะห้ามนับเป็นปัดเปลี่ยนโหมด:
 * ช่องกรอก · แถวที่ปัดลบได้ (.swipe) · แถบที่เลื่อนแนวนอนได้ · แผ่น/หน้าฝึกที่เปิดทับ (มี dialog เปิดอยู่ทั้งหน้า)
 */
export function blocksModeSwipe(target: EventTarget | null, doc: Document = document): boolean {
  if (doc.querySelector('[role="dialog"]')) return true
  const el = target instanceof Element ? target : null
  if (!el) return false
  if (el.closest('input, textarea, select, [contenteditable="true"], .swipe, [data-no-mode-swipe]')) return true
  for (let n: Element | null = el; n && n !== doc.body; n = n.parentElement) {
    if (n.scrollWidth > n.clientWidth + 1) {
      const ox = getComputedStyle(n).overflowX
      if (ox === 'auto' || ox === 'scroll') return true
    }
  }
  return false
}

/** ฟังการปัดทั้งหน้า (ไม่ preventDefault — เลื่อนจอแนวตั้งได้ตามปกติ) */
export function useModeSwipe(mode: AppMode, enabled: boolean, onMode: (m: AppMode, dir: SwipeDir) => void): void {
  const start = useRef<TouchPoint | null>(null)
  const latest = useRef({ mode, onMode })
  latest.current = { mode, onMode }
  useEffect(() => {
    if (!enabled) return
    const down = (e: TouchEvent) => {
      // นิ้วเดียวเท่านั้น (สองนิ้ว = ซูม/อื่นๆ)
      start.current = e.touches.length === 1 && !blocksModeSwipe(e.target) ? { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now() } : null
    }
    const up = (e: TouchEvent) => {
      const a = start.current
      start.current = null
      const touch = e.changedTouches[0]
      if (!a || !touch || e.touches.length > 0) return
      const dir = swipeDirection(a, { x: touch.clientX, y: touch.clientY, t: Date.now() })
      const next = dir && modeAfterSwipe(latest.current.mode, dir)
      if (dir && next) latest.current.onMode(next, dir)
    }
    const cancel = () => { start.current = null }
    window.addEventListener('touchstart', down, { passive: true })
    window.addEventListener('touchend', up, { passive: true })
    window.addEventListener('touchcancel', cancel, { passive: true })
    return () => {
      window.removeEventListener('touchstart', down)
      window.removeEventListener('touchend', up)
      window.removeEventListener('touchcancel', cancel)
    }
  }, [enabled])
}
