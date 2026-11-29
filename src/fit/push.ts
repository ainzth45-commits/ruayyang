// แจ้งเตือนวันฝึก 07:00 (Web Push) + ตัวเลขบนไอคอนแอป (Badging API) ฝั่งหน้าเว็บ
// iPhone: ใช้ได้เฉพาะแอปที่ "เพิ่มลงหน้าจอโฮม" แล้ว (iOS 16.4+) · ทุกฟังก์ชันที่นี่ไม่ทำให้แอปพัง ถ้าเครื่องไม่รองรับ
import { addDays, bangkokToday } from '../domain/month'
import { countsAsTrained, planStart } from './logic'
import { VAPID_PUBLIC_KEY } from './pushConfig'
import { bangkokNow, pendingCount, type ReminderState } from './reminder'
import type { FitRepo } from './repo'
import type { FitSchedule, FitSession, FitTemplate } from './types'

export type PushStatus = 'unsupported' | 'needs-install' | 'denied' | 'off' | 'on'

/** base64url (คีย์ VAPID) → bytes สำหรับ applicationServerKey */
export function urlBase64ToUint8Array(s: string): Uint8Array<ArrayBuffer> {
  const pad = '='.repeat((4 - (s.length % 4)) % 4)
  const b64 = (s + pad).replace(/-/g, '+').replace(/_/g, '/')
  const raw = atob(b64)
  const out = new Uint8Array(new ArrayBuffer(raw.length))
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i)
  return out
}

function isIOS(): boolean {
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
}

function isStandalone(): boolean {
  const nav = navigator as Navigator & { standalone?: boolean }
  return nav.standalone === true || (typeof matchMedia === 'function' && matchMedia('(display-mode: standalone)').matches)
}

function supported(): boolean {
  return typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
}

async function registration(timeoutMs = 8000): Promise<ServiceWorkerRegistration> {
  const timeout = new Promise<never>((_r, reject) => setTimeout(() => reject(new Error('ยังไม่พร้อมรับแจ้งเตือน: ใช้ได้เฉพาะแอปจริงที่เพิ่มลงหน้าจอโฮมแล้ว')), timeoutMs))
  return Promise.race([navigator.serviceWorker.ready, timeout])
}

export async function pushStatus(): Promise<PushStatus> {
  if (!supported()) return isIOS() && !isStandalone() ? 'needs-install' : 'unsupported'
  if (isIOS() && !isStandalone()) return 'needs-install'
  if (Notification.permission === 'denied') return 'denied'
  try {
    const reg = await navigator.serviceWorker.getRegistration()
    const sub = await reg?.pushManager.getSubscription()
    return sub ? 'on' : 'off'
  } catch {
    return 'off'
  }
}

/** ต้องเรียกจากการแตะปุ่มเท่านั้น (iOS ขออนุญาตได้เฉพาะตอนผู้ใช้กด) */
export async function enablePush(repo: FitRepo): Promise<void> {
  if (!supported()) throw new Error('เครื่องนี้ยังไม่รองรับแจ้งเตือน (iPhone ต้องเป็น iOS 16.4 ขึ้นไป และเปิดจากไอคอนบนหน้าจอโฮม)')
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') throw new Error('ยังไม่ได้อนุญาตแจ้งเตือน เปิดได้ที่ ตั้งค่า iPhone → การแจ้งเตือน → รวยยัง?')
  const reg = await registration()
  const sub = (await reg.pushManager.getSubscription())
    ?? await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY) })
  const json = sub.toJSON()
  if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) throw new Error('ลงทะเบียนแจ้งเตือนไม่สำเร็จ กรุณาลองใหม่')
  await repo.savePushSubscription({ endpoint: json.endpoint, p256dh: json.keys.p256dh, auth: json.keys.auth })
}

export async function disablePush(repo: FitRepo): Promise<void> {
  if (!supported()) return
  const reg = await navigator.serviceWorker.getRegistration()
  const sub = await reg?.pushManager.getSubscription()
  if (!sub) return
  await repo.deletePushSubscription(sub.endpoint)
  await sub.unsubscribe().catch(() => false)
}

/** ตั้งตัวเลขบนไอคอนแอป (0 = ลบ) — เครื่องที่ไม่รองรับเงียบไป */
export async function syncBadge(count: number): Promise<void> {
  const nav = (typeof navigator === 'undefined' ? null : navigator) as (Navigator & { setAppBadge?: (n?: number) => Promise<void>; clearAppBadge?: () => Promise<void> }) | null
  if (!nav?.setAppBadge || !nav.clearAppBadge) return
  try {
    if (count > 0) await nav.setAppBadge(count)
    else await nav.clearAppBadge()
  } catch { /* ยังไม่ได้อนุญาตแจ้งเตือน = ตั้งตัวเลขไม่ได้ ไม่เป็นไร */ }
}

/** ตัวเลขบนไอคอนจากข้อมูลที่แอปมี (กติกาเดียวกับแจ้งเตือน 07:00 ฝั่งหลังบ้าน) */
export function badgeCount(templates: Pick<FitTemplate, 'createdAt'>[], schedule: FitSchedule, sessions: Pick<FitSession, 'date' | 'startedAt' | 'endedAt'>[], now = new Date()): number {
  const state: ReminderState = {
    ...bangkokNow(now),
    schedule,
    // บันทึกเองไม่ครบทุกท่า ยังไม่นับว่าฝึก (จุดแดงค้าง)
    sessionDates: sessions.filter(countsAsTrained).map((s) => s.date),
    planStart: planStart(templates, sessions),
  }
  return pendingCount(state)
}

/** อัปเดตตัวเลขบนไอคอนตอนเปิดแอป (ไม่ต้องเข้าโหมดฟิต) — ไม่ throw */
export async function refreshBadge(repo: FitRepo): Promise<void> {
  try {
    const today = bangkokToday()
    const [templates, schedule, sessions] = await Promise.all([repo.listTemplates(), repo.getSchedule(), repo.listSessions(addDays(today, -120), today)])
    await syncBadge(badgeCount(templates, schedule, sessions))
  } catch { /* เน็ตหลุด/ยังไม่มีตาราง: ปล่อยตัวเลขเดิมไว้ */ }
}
