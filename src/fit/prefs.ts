// ค่าที่เก็บในเครื่อง (ไม่ใช่ข้อมูลการฝึก): เสียงติ๊กนับวินาทีระหว่างพัก — ค่าเริ่มต้นเปิด
const TICK_KEY = 'ruayyang-fit-tick'
const PICK_KEY = 'ruayyang-fit-today-pick'

/** ชุดที่เลือกเล่นแทนของวันนี้ (เลือกในหน้าวันนี้ เริ่มฝึกที่ปุ่มกลาง) — ข้ามวันแล้วหมดอายุเอง */
export function getTodayPick(today: string): string | null {
  try {
    const v = JSON.parse(localStorage.getItem(PICK_KEY) ?? 'null') as { date?: unknown; templateId?: unknown } | null
    return v && v.date === today && typeof v.templateId === 'string' ? v.templateId : null
  } catch { return null }
}

export function setTodayPick(today: string, templateId: string | null): void {
  try {
    if (templateId) localStorage.setItem(PICK_KEY, JSON.stringify({ date: today, templateId }))
    else localStorage.removeItem(PICK_KEY)
  } catch { /* เขียนไม่ได้ก็ไม่เป็นไร */ }
}

export function isTickOn(): boolean {
  try { return localStorage.getItem(TICK_KEY) !== 'off' } catch { return true }
}

export function setTickOn(on: boolean): void {
  try { localStorage.setItem(TICK_KEY, on ? 'on' : 'off') } catch { /* เขียนไม่ได้ก็ไม่เป็นไร */ }
}
