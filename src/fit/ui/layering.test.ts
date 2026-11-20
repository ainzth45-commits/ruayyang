// กันบั๊กที่เคยเจอ: แผ่น (sheet) เลือกท่า/แก้เซ็ตไปเปิดอยู่ใต้หน้าฝึก มองไม่เห็น
// jsdom ไม่คำนวณ CSS จึงตรวจค่า z-index จากไฟล์ CSS โดยตรง
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const css = (f: string) => readFileSync(new URL(f, import.meta.url), 'utf8')
function zIndex(source: string, selector: string): number {
  const rule = new RegExp(`(^|\\n)${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{([^}]*)\\}`).exec(source)
  const z = rule && /z-index:\s*(\d+)/.exec(rule[2])
  if (!z) throw new Error(`ไม่พบ z-index ของ ${selector}`)
  return Number(z[1])
}

describe('workout screen layering', () => {
  it('sits above the tab bar but below sheets and their scrim', () => {
    const app = css('../../ui/styles/app.css')
    const fit = css('./fit.css')
    const work = zIndex(fit, '.fit-work')
    expect(work).toBeGreaterThan(zIndex(app, '.tabbar'))
    expect(work).toBeLessThan(zIndex(app, '.scrim'))
    expect(work).toBeLessThan(zIndex(app, '.sheet-viewport'))
  })
})
