// โหมด preview ในเครื่อง (dev เท่านั้น) — import แบบ dynamic จาก index.ts ภายใต้ import.meta.env.DEV
import type { Backend } from './index'
import type { Auth, AuthUser } from './repo'
import { indexedDbSlipStore, LocalRepo } from './localRepo'
import { bangkokToday } from '../domain/month'
import { ensureDefaultCategories, importSeed, type Seed } from '../domain/plan'
import { seedDemo } from './demoData'
import { LocalFitRepo } from '../fit/localFitRepo'

const DEMO_FLAG = 'ruayyang-demo'
const DEMO_VERSION = '3'
const FIT_DEMO_FLAG = 'ruayyang-fit-demo'
const FIT_DEMO_VERSION = '2'

/** ล้างข้อมูลโหมด preview ทั้งหมด (localStorage ของแอป + รูปสลิปใน IndexedDB) */
export async function resetLocalData(): Promise<void> {
  localStorage.removeItem('ledger-local-v1')
  localStorage.removeItem('ruayyang-fit-v1')
  localStorage.removeItem(DEMO_FLAG)
  localStorage.removeItem(FIT_DEMO_FLAG)
  await new Promise<void>((resolve) => {
    const req = indexedDB.deleteDatabase('ledger-slips')
    req.onsuccess = req.onerror = req.onblocked = () => resolve()
  })
}

export async function createLocalBackend(): Promise<Backend> {
  // preview.html เปิดด้วย ?demo=1 → ล้างแล้วใส่ข้อมูลจำลองครั้งเดียว (เปลี่ยน DEMO_VERSION เพื่อรีเซ็ตใหม่)
  const wantDemo = new URLSearchParams(location.search).has('demo')
  if (wantDemo && localStorage.getItem(DEMO_FLAG) !== DEMO_VERSION) await resetLocalData()
  const slips = indexedDbSlipStore()
  const repo = new LocalRepo(localStorage, slips)
  if (repo.isEmpty()) {
    // โหลดข้อมูลจากชีตจริง (private/seed.json ไม่อยู่ใน repo) ผ่าน middleware ของ dev server ใน vite.config.ts
    const res = await fetch(`${import.meta.env.BASE_URL}__dev/seed.json`).catch(() => null)
    if (res?.ok) await importSeed(repo, (await res.json()) as Seed)
    if (wantDemo) {
      await ensureDefaultCategories(repo)
      await seedDemo(repo, bangkokToday())
      localStorage.setItem(DEMO_FLAG, DEMO_VERSION)
    }
  }
  const fit = new LocalFitRepo(localStorage, slips)
  // ?demo=1 หรือ ?fitdemo=1 → ใส่ประวัติฝึกจำลอง ครั้งเดียวต่อเครื่อง (fitdemo ไม่ล้างข้อมูลอื่น · ไม่ทับวันที่มีการฝึกแล้ว · รูปท่าอยู่ครบ)
  if ((wantDemo || new URLSearchParams(location.search).has('fitdemo')) && localStorage.getItem(FIT_DEMO_FLAG) !== FIT_DEMO_VERSION) {
    const { removeV1Demo, seedFitDemo } = await import('../fit/demoData')
    if (localStorage.getItem(FIT_DEMO_FLAG) === '1') await removeV1Demo(fit, bangkokToday()).catch(() => 0)
    await seedFitDemo(fit, bangkokToday()).then(() => localStorage.setItem(FIT_DEMO_FLAG, FIT_DEMO_VERSION), (e) => console.error('ใส่ข้อมูลฝึกจำลองไม่สำเร็จ', e))
  }
  return { repo, auth: localAuth(), fit }
}

/** login จำลองสำหรับ preview — รหัสอะไรก็ได้ที่ไม่ว่าง */
function localAuth(): Auth {
  const KEY = 'ledger-local-user'
  const listeners = new Set<(u: AuthUser | null) => void>()
  const read = (): AuthUser | null => {
    const v = localStorage.getItem(KEY)
    return v ? { id: 'local', email: v } : null
  }
  return {
    async currentUser() { return read() },
    async signIn(email, password) {
      if (!email.trim() || !password) throw new Error('กรุณากรอกอีเมลและรหัสผ่าน')
      localStorage.setItem(KEY, email.trim())
      const u = read()!
      listeners.forEach((l) => l(u))
      return u
    },
    async signOut() {
      localStorage.removeItem(KEY)
      listeners.forEach((l) => l(null))
    },
    onChange(cb) {
      listeners.add(cb)
      return () => void listeners.delete(cb)
    },
  }
}
