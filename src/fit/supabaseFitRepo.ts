import type { PostgrestError, SupabaseClient } from '@supabase/supabase-js'
import type { DateKey } from '../domain/types'
import { DEFAULT_SETTINGS, emptySchedule } from './logic'
import { validateExercise, validatePushKeys, validateSessionTimes, validateSet, validateSettings, validateTemplate, type FitRepo, type PushKeys } from './repo'
import type { FitExercise, FitSession, FitSet, FitSettings, FitTemplate, NewFitExercise, NewFitSet, Weekday } from './types'

type Row = Record<string, any>
const BUCKET = 'fit-images'
/** เช็กความพร้อมโหมดฟิตนานสุดเท่านี้ เกินแล้วถือว่ายังไม่พร้อม (ซ่อนไว้ก่อน) */
export const READY_TIMEOUT_MS = 4000
const IMAGE_EXT: Record<string, string> = { 'image/png': 'png', 'image/webp': 'webp', 'image/jpeg': 'jpg' }

function fail(error: PostgrestError | Error | null, what: string): never {
  console.error(what, error)
  const code = error && 'code' in error ? (error as PostgrestError).code : ''
  const msg = error?.message ?? ''
  if (code === '42P01' || code === 'PGRST205' || /relation .*fit_|Could not find the table/i.test(msg)) throw new Error('ต้องอัปเดตฐานข้อมูลสำหรับโหมดฟิตก่อน กรุณาติดต่อผู้ดูแล')
  if (code === '23505') throw new Error('ข้อมูลนี้มีอยู่แล้ว')
  if (code === '23514') throw new Error(`${what}ไม่สำเร็จ: ค่าไม่ถูกต้อง`)
  if (/JWT|token|401/i.test(msg)) throw new Error('เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่')
  if (/fetch|network|Failed to/i.test(msg)) throw new Error('เชื่อมต่อไม่ได้ ตรวจอินเทอร์เน็ตแล้วลองใหม่')
  throw new Error(`${what}ไม่สำเร็จ`)
}

const mapTemplate = (r: Row): FitTemplate => ({ id: r.id, name: r.name, sort: r.sort, createdAt: r.created_at })
const mapExercise = (r: Row): FitExercise => ({
  id: r.id, templateId: r.template_id, name: r.name, sort: r.sort, sets: r.sets, repsMin: r.reps_min, repsMax: r.reps_max,
  perSide: r.per_side, weightG: r.weight_g, restSec: r.rest_sec, note: r.note, videoUrl: r.video_url,
  imageStartPath: r.image_start_path, imageEndPath: r.image_end_path,
})
const exerciseRow = (e: NewFitExercise): Row => ({
  template_id: e.templateId, name: e.name.trim(), sort: e.sort, sets: e.sets, reps_min: e.repsMin, reps_max: e.repsMax,
  per_side: e.perSide, weight_g: e.weightG, rest_sec: e.restSec, note: e.note, video_url: e.videoUrl,
  image_start_path: e.imageStartPath, image_end_path: e.imageEndPath,
})
const mapSession = (r: Row): FitSession => ({ id: r.id, date: r.date, templateId: r.template_id, plan: r.plan, startedAt: r.started_at, endedAt: r.ended_at })
const mapSet = (r: Row): FitSet => ({
  id: r.id, sessionId: r.session_id, exerciseId: r.exercise_id, setNo: r.set_no, reps: r.reps, weightG: r.weight_g, loggedAt: r.logged_at, restUntil: r.rest_until,
})

export class SupabaseFitRepo implements FitRepo {
  readonly kind = 'supabase' as const
  constructor(private sb: SupabaseClient) {}

  private async uid(): Promise<string> {
    const { data } = await this.sb.auth.getSession()
    const id = data.session?.user.id
    if (!id) throw new Error('เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่')
    return id
  }

  async isReady() {
    // เช็กครั้งเดียวและจำกัดเวลา: เปิดแอปค้างในโหมดฟิตจะรอตัวโหลดอยู่ ห้ามให้ค้างนาน
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), READY_TIMEOUT_MS)
    try {
      // ห้ามใช้ head:true — คำตอบ HEAD ไม่มี body, postgrest-js จะแปลง 404 (ไม่มีตาราง) เป็น 204 ไม่มี error
      // GET ธรรมดา: ไม่มีตาราง = error PGRST205 · มีตารางแต่ยังว่าง/RLS กรองหมด = [] ไม่มี error (พร้อม)
      // retry(false): postgrest-js ลองใหม่เองเมื่อเน็ตล่ม 3 รอบ (1+2+4 วิ) — ไม่ต้องการตอนเช็กความพร้อม
      const { error } = await this.sb.from('fit_templates').select('id').limit(1).retry(false).abortSignal(controller.signal)
      if (!error) return true
      // PGRST205 = ไม่มีตารางใน schema cache · 42P01 = relation does not exist → ยังไม่ได้รัน migration โหมดฟิต
      if (!['PGRST205', '42P01'].includes(error.code ?? '')) console.warn('เช็กฐานข้อมูลโหมดฟิตไม่สำเร็จ', error.code)
      return false
    } catch (e) {
      console.warn('เช็กฐานข้อมูลโหมดฟิตไม่สำเร็จ', e)
      return false
    } finally {
      clearTimeout(timer)
    }
  }

  async listTemplates() {
    const { data, error } = await this.sb.from('fit_templates').select('id,name,sort,created_at').order('sort')
    if (error) fail(error, 'โหลดชุดท่า')
    return (data ?? []).map(mapTemplate)
  }

  async saveTemplate(t: Omit<FitTemplate, 'id' | 'createdAt'> & { id?: string }) {
    validateTemplate(t)
    const row = { name: t.name.trim(), sort: t.sort }
    const q = t.id ? this.sb.from('fit_templates').update(row).eq('id', t.id) : this.sb.from('fit_templates').insert(row)
    const { data, error } = await q.select('id,name,sort,created_at').single()
    if (error) fail(error, 'บันทึกชุดท่า')
    return mapTemplate(data)
  }

  async deleteTemplate(id: string) {
    const { data: ex, error: e1 } = await this.sb.from('fit_exercises').select('image_start_path,image_end_path').eq('template_id', id)
    if (e1) fail(e1, 'ลบชุดท่า')
    const { error } = await this.sb.from('fit_templates').delete().eq('id', id)
    if (error) fail(error, 'ลบชุดท่า')
    return this.dropImages(ex ?? [])
  }

  async listExercises() {
    const { data, error } = await this.sb.from('fit_exercises').select('*').order('sort')
    if (error) fail(error, 'โหลดท่าฝึก')
    return (data ?? []).map(mapExercise)
  }

  async saveExercise(e: NewFitExercise & { id?: string }) {
    validateExercise(e)
    const row = exerciseRow(e)
    const q = e.id ? this.sb.from('fit_exercises').update(row).eq('id', e.id) : this.sb.from('fit_exercises').insert(row)
    const { data, error } = await q.select('*').single()
    if (error) fail(error, 'บันทึกท่า')
    return mapExercise(data)
  }

  async deleteExercise(id: string) {
    const { data, error } = await this.sb.from('fit_exercises').delete().eq('id', id).select('image_start_path,image_end_path')
    if (error) fail(error, 'ลบท่า')
    return this.dropImages(data ?? [])
  }

  private async dropImages(rows: Row[]): Promise<string | null> {
    const paths = rows.flatMap((r) => [r.image_start_path, r.image_end_path]).filter((p): p is string => typeof p === 'string' && !!p)
    if (!paths.length) return null
    const { error } = await this.sb.storage.from(BUCKET).remove(paths)
    if (error) console.error('ลบรูปท่า', error)
    return error ? 'ลบท่าแล้ว แต่ลบรูปท่าบางรูปไม่สำเร็จ' : null
  }

  async getSchedule() {
    const { data, error } = await this.sb.from('fit_schedule').select('weekday,template_id')
    if (error) fail(error, 'โหลดตารางสัปดาห์')
    const s = emptySchedule()
    for (const r of data ?? []) if (r.weekday >= 1 && r.weekday <= 7) s[r.weekday as Weekday] = r.template_id
    return s
  }

  async setScheduleDay(day: Weekday, templateId: string | null) {
    if (!Number.isInteger(day) || day < 1 || day > 7) throw new Error('วันในสัปดาห์ไม่ถูกต้อง')
    const { error } = await this.sb.from('fit_schedule').upsert({ user_id: await this.uid(), weekday: day, template_id: templateId }, { onConflict: 'user_id,weekday' })
    if (error) fail(error, 'บันทึกตารางสัปดาห์')
  }

  async getSettings(): Promise<FitSettings> {
    const { data, error } = await this.sb.from('fit_settings').select('transition_rest_sec,weights_g').maybeSingle()
    if (error) fail(error, 'โหลดตั้งค่าการฝึก')
    return data ? { transitionRestSec: data.transition_rest_sec, weightsG: data.weights_g } : { ...DEFAULT_SETTINGS, weightsG: [...DEFAULT_SETTINGS.weightsG] }
  }

  async saveSettings(s: FitSettings) {
    validateSettings(s)
    const { error } = await this.sb.from('fit_settings').upsert({ user_id: await this.uid(), transition_rest_sec: s.transitionRestSec, weights_g: s.weightsG }, { onConflict: 'user_id' })
    if (error) fail(error, 'บันทึกตั้งค่าการฝึก')
  }

  async listSessions(from: DateKey, to: DateKey) {
    const { data, error } = await this.sb.from('fit_sessions').select('id,date,template_id,plan,started_at,ended_at').gte('date', from).lte('date', to).order('date', { ascending: false })
    if (error) fail(error, 'โหลดประวัติการฝึก')
    return (data ?? []).map(mapSession)
  }

  async startSession(s: Omit<FitSession, 'id' | 'endedAt'>) {
    validateSessionTimes(s.startedAt, null)
    const { data, error } = await this.sb.from('fit_sessions')
      .insert({ date: s.date, template_id: s.templateId, plan: s.plan, started_at: s.startedAt })
      .select('id,date,template_id,plan,started_at,ended_at').single()
    if (error?.code === '23505') throw new Error('วันนี้เริ่มฝึกไปแล้ว')
    if (error) fail(error, 'เริ่มฝึก')
    return mapSession(data)
  }

  async finishSession(id: string, endedAt: string) {
    const { error } = await this.sb.from('fit_sessions').update({ ended_at: endedAt }).eq('id', id).is('ended_at', null)
    if (error) fail(error, 'จบการฝึก')
  }

  async updateSession(id: string, patch: Partial<Pick<FitSession, 'startedAt' | 'endedAt'>>) {
    const row: { started_at?: string | null; ended_at?: string | null } = {}
    if (patch.startedAt !== undefined) row.started_at = patch.startedAt
    if (patch.endedAt !== undefined) row.ended_at = patch.endedAt
    if (!Object.keys(row).length) return
    validateSessionTimes(patch.startedAt ?? null, patch.endedAt ?? null)
    // ไม่ต้องอ่านค่าเดิมมาเช็ก: ฐานข้อมูลมี check (ended_at >= started_at) กันไว้อีกชั้น
    const { error } = await this.sb.from('fit_sessions').update(row).eq('id', id)
    if (error) fail(error, 'บันทึกการฝึก')
  }

  async deleteSession(id: string) {
    const { error } = await this.sb.from('fit_sessions').delete().eq('id', id)
    if (error) fail(error, 'ยกเลิกการฝึก')
  }

  async listSets(sessionIds: string[]) {
    if (!sessionIds.length) return []
    const out: FitSet[] = []
    // แบ่งก้อนกัน URL ยาวเกิน (in.(...) ของ PostgREST อยู่ใน query string)
    for (let i = 0; i < sessionIds.length; i += 60) {
      const { data, error } = await this.sb.from('fit_sets').select('*').in('session_id', sessionIds.slice(i, i + 60))
      if (error) fail(error, 'โหลดเซ็ต')
      out.push(...(data ?? []).map(mapSet))
    }
    return out
  }

  async logSet(s: NewFitSet) {
    validateSet(s)
    const { data, error } = await this.sb.from('fit_sets')
      .upsert({ session_id: s.sessionId, exercise_id: s.exerciseId, set_no: s.setNo, reps: s.reps, weight_g: s.weightG, logged_at: s.loggedAt, rest_until: s.restUntil }, { onConflict: 'session_id,exercise_id,set_no' })
      .select('*').single()
    if (error) fail(error, 'บันทึกเซ็ต')
    return mapSet(data)
  }

  async updateSet(id: string, patch: Partial<Pick<FitSet, 'reps' | 'weightG' | 'restUntil'>>) {
    const row: Row = {}
    if (patch.reps !== undefined) row.reps = patch.reps
    if (patch.weightG !== undefined) row.weight_g = patch.weightG
    if (patch.restUntil !== undefined) row.rest_until = patch.restUntil
    const { error } = await this.sb.from('fit_sets').update(row).eq('id', id)
    if (error) fail(error, 'แก้เซ็ต')
  }

  async deleteSet(id: string) {
    const { error } = await this.sb.from('fit_sets').delete().eq('id', id)
    if (error) fail(error, 'ลบเซ็ต')
  }

  async savePushSubscription(s: PushKeys) {
    validatePushKeys(s)
    const { error } = await this.sb.from('push_subscriptions').upsert({ endpoint: s.endpoint, p256dh: s.p256dh, auth: s.auth }, { onConflict: 'endpoint' })
    if (error) fail(error, 'เปิดแจ้งเตือน')
  }

  async deletePushSubscription(endpoint: string) {
    const { error } = await this.sb.from('push_subscriptions').delete().eq('endpoint', endpoint)
    if (error) fail(error, 'ปิดแจ้งเตือน')
  }

  async sendTestPush(): Promise<number> {
    const { data, error } = await this.sb.functions.invoke<{ sent?: number }>('fit-reminder', { body: { mode: 'test' } })
    if (error) fail(new Error(error.message), 'ทดลองแจ้งเตือน')
    return typeof data?.sent === 'number' ? data.sent : 0
  }

  async uploadImage(file: Blob) {
    const ext = IMAGE_EXT[file.type]
    if (!ext) throw new Error('รูปท่าต้องเป็น PNG, WebP หรือ JPEG')
    const path = `${await this.uid()}/exercises/${crypto.randomUUID()}.${ext}`
    const { error } = await this.sb.storage.from(BUCKET).upload(path, file, { contentType: file.type, upsert: false })
    if (error) fail(error, 'อัปโหลดรูปท่า')
    return path
  }

  async imageUrl(path: string) {
    const { data, error } = await this.sb.storage.from(BUCKET).createSignedUrl(path, 3600)
    if (error) fail(error, 'เปิดรูปท่า')
    return data.signedUrl
  }

  async deleteImage(path: string) {
    const { error } = await this.sb.storage.from(BUCKET).remove([path])
    if (error) fail(error, 'ลบรูปท่า')
  }
}
