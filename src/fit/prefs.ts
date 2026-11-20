// ค่าที่เก็บในเครื่อง (ไม่ใช่ข้อมูลการฝึก): เสียงติ๊กนับวินาทีระหว่างพัก — ค่าเริ่มต้นเปิด
const TICK_KEY = 'ruayyang-fit-tick'

export function isTickOn(): boolean {
  try { return localStorage.getItem(TICK_KEY) !== 'off' } catch { return true }
}

export function setTickOn(on: boolean): void {
  try { localStorage.setItem(TICK_KEY, on ? 'on' : 'off') } catch { /* เขียนไม่ได้ก็ไม่เป็นไร */ }
}
