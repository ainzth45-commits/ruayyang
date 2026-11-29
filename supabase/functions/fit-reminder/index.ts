// Edge Function: แจ้งเตือนวันฝึก 07:00 (เวลาไทย) + ตัวเลขบนไอคอน
// โหมด cron  : pg_cron เรียกพร้อม x-cron-secret → ส่งให้ทุกผู้ใช้ที่ลงทะเบียนเครื่องไว้ (เฉพาะวันที่ควรเตือน · กันส่งซ้ำด้วย fit_reminder_log)
// โหมด test  : แอปเรียกพร้อม JWT ผู้ใช้ → ส่งแจ้งเตือนทดลองให้เครื่องของผู้ใช้นั้นทันที
// deploy แบบ --no-verify-jwt เพราะ cron ไม่มี JWT — ตรวจสิทธิ์เองทั้งสองโหมด
import { createClient, type SupabaseClient } from 'jsr:@supabase/supabase-js@2'
import * as webpush from 'jsr:@negrel/webpush@0.5.0'
import { bangkokNow, pendingCount, reminderMessage, scheduledTemplate, shouldNotify, type ReminderState } from '../_shared/reminder.ts'

const APP_URL = 'https://ainzth45-commits.github.io/ruayyang/#fit-today'
// RFC 8292: ผู้ติดต่อของเซิร์ฟเวอร์ — ใช้ URL แอป ไม่ใส่อีเมลส่วนตัวให้ push service ภายนอก
const CONTACT = 'https://ainzth45-commits.github.io/ruayyang/'

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

const bangkokDate = (iso: string) => bangkokNow(new Date(iso)).today
// วันที่นับว่าฝึกแล้ว = กดเริ่มฝึก หรือบันทึกเองครบทุกท่า (ended_at) — บันทึกเองไม่ครบยังไม่นับ (กติกาเดียวกับ countsAsTrained ในแอป)
const TRAINED = 'started_at.not.is.null,ended_at.not.is.null'

interface Outcome { user: number; sent: number; removed: number; skipped?: string; failed?: boolean }

async function forUser(db: SupabaseClient, app: webpush.ApplicationServer, userId: string, test: boolean): Promise<Outcome> {
  const now = bangkokNow(new Date())
  const [tpl, sched, last, first, todaySession, subs] = await Promise.all([
    db.from('fit_templates').select('id,name,created_at').eq('user_id', userId),
    db.from('fit_schedule').select('weekday,template_id').eq('user_id', userId),
    db.from('fit_sessions').select('date').eq('user_id', userId).or(TRAINED).order('date', { ascending: false }).limit(1),
    db.from('fit_sessions').select('date').eq('user_id', userId).order('date', { ascending: true }).limit(1),
    db.from('fit_sessions').select('id').eq('user_id', userId).eq('date', now.today).or(TRAINED).limit(1),
    db.from('push_subscriptions').select('id,endpoint,p256dh,auth').eq('user_id', userId),
  ])
  for (const r of [tpl, sched, last, first, todaySession, subs]) if (r.error) throw new Error(`query: ${r.error.code ?? r.error.message}`)

  const schedule: ReminderState['schedule'] = {}
  for (const row of sched.data ?? []) schedule[row.weekday] = row.template_id
  const starts = [...(tpl.data ?? []).map((t) => bangkokDate(t.created_at)), ...(first.data ?? []).map((s) => s.date)]
  const state: ReminderState = {
    ...now,
    schedule,
    sessionDates: [...(last.data ?? []).map((s) => s.date), ...((todaySession.data ?? []).length ? [now.today] : [])],
    planStart: starts.length ? starts.sort()[0] : null,
  }
  const pending = pendingCount(state)

  if (!test) {
    if (!shouldNotify(state)) return { user: 1, sent: 0, removed: 0, skipped: 'not-due' }
    const logged = await db.from('fit_reminder_log').select('date').eq('user_id', userId).eq('date', now.today).limit(1)
    if (logged.error) throw new Error(`log: ${logged.error.code}`)
    if ((logged.data ?? []).length) return { user: 1, sent: 0, removed: 0, skipped: 'already-sent' }
  }

  let message: { title: string; body: string }
  if (test) {
    message = { title: 'ฟิตยัง? ทดลองแจ้งเตือน', body: pending > 0 ? `แจ้งเตือนใช้ได้แล้ว · ตอนนี้ค้างฝึก ${pending} วัน` : 'แจ้งเตือนใช้ได้แล้ว · ไม่มีวันฝึกค้าง' }
  } else {
    const templateId = scheduledTemplate(state)
    const name = (tpl.data ?? []).find((t) => t.id === templateId)?.name ?? 'วันฝึก'
    const count = templateId ? (await db.from('fit_exercises').select('id', { count: 'exact', head: true }).eq('template_id', templateId)).count ?? 0 : 0
    message = reminderMessage({ templateName: name, exerciseCount: count, pending })
  }
  const payload = JSON.stringify({ ...message, badge: pending, url: APP_URL })

  let sent = 0
  let removed = 0
  for (const s of subs.data ?? []) {
    try {
      const subscriber = app.subscribe({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } })
      await subscriber.pushTextMessage(payload, { urgency: webpush.Urgency.High, ttl: 6 * 3600, topic: 'fit-reminder' })
      sent++
      await db.from('push_subscriptions').update({ last_success_at: new Date().toISOString() }).eq('id', s.id)
    } catch (e) {
      // 404/410 = เครื่องยกเลิกแจ้งเตือนหรือลบแอปแล้ว → ล้างทิ้ง · อย่างอื่นปล่อยไว้ลองใหม่พรุ่งนี้
      const status = e instanceof webpush.PushMessageError ? e.response.status : 0
      if (status === 404 || status === 410) {
        await db.from('push_subscriptions').delete().eq('id', s.id)
        removed++
      } else {
        console.error('push failed', status || (e as Error).message)
      }
    }
  }
  if (!test && sent > 0) {
    const log = await db.from('fit_reminder_log').insert({ user_id: userId, date: now.today, pending })
    // บันทึกไม่ได้ = รอบหน้าอาจส่งซ้ำ แต่แจ้งเตือนวันนี้ส่งไปแล้ว ไม่ถือว่าล้ม
    if (log.error) console.error('reminder log failed', log.error.code)
  }
  return { user: 1, sent, removed }
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'method' })
  const body = await req.json().catch(() => ({})) as { mode?: string }
  const url = Deno.env.get('SUPABASE_URL')
  const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  const vapid = Deno.env.get('FIT_VAPID_KEYS')
  const cronSecret = Deno.env.get('FIT_REMINDER_SECRET') ?? ''
  if (!url || !service || !vapid) return json(500, { error: 'not-configured' })
  const db = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } })

  let users: string[]
  const test = body.mode === 'test'
  if (test) {
    const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
    const { data, error } = await db.auth.getUser(token)
    if (error || !data.user) return json(401, { error: 'unauthorized' })
    users = [data.user.id]
  } else {
    if (!safeEqual(req.headers.get('x-cron-secret') ?? '', cronSecret)) return json(401, { error: 'unauthorized' })
    const { data, error } = await db.from('push_subscriptions').select('user_id')
    if (error) return json(500, { error: 'query' })
    users = [...new Set((data ?? []).map((r) => r.user_id as string))]
  }

  try {
    const app = await webpush.ApplicationServer.new({ contactInformation: CONTACT, vapidKeys: await webpush.importVapidKeys(JSON.parse(vapid)) })
    const results: Outcome[] = []
    // ผู้ใช้คนหนึ่งพัง ไม่ให้คนอื่นพลาดแจ้งเตือน
    for (const u of users) {
      try {
        results.push(await forUser(db, app, u, test))
      } catch (e) {
        console.error('user failed', (e as Error).message)
        results.push({ user: 1, sent: 0, removed: 0, failed: true })
      }
    }
    const failed = results.filter((r) => r.failed).length
    if (test && failed) return json(500, { error: 'failed' })
    return json(200, { users: users.length, sent: results.reduce((a, r) => a + r.sent, 0), removed: results.reduce((a, r) => a + r.removed, 0), failed, skipped: results.filter((r) => r.skipped).map((r) => r.skipped) })
  } catch (e) {
    console.error('fit-reminder failed', (e as Error).message)
    return json(500, { error: 'failed' })
  }
})
