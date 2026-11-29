// โหมดฟิตแบบเก็บในเครื่อง — ใช้กับ preview/dev และเทส (กติกาเดียวกับ Supabase: วันละ 1 การฝึก, เซ็ตไม่ซ้ำ)
import type { KV, SlipStore } from '../data/localRepo'
import type { DateKey } from '../domain/types'
import { DEFAULT_SETTINGS, emptySchedule } from './logic'
import { validateExercise, validatePushKeys, validateSessionTimes, validateSet, validateSettings, validateTemplate, type FitRepo, type PushKeys } from './repo'
import type { FitExercise, FitSchedule, FitSession, FitSet, FitSettings, FitTemplate, NewFitExercise, NewFitSet, Weekday } from './types'

interface State {
  templates: FitTemplate[]
  exercises: FitExercise[]
  schedule: FitSchedule
  settings: FitSettings
  sessions: FitSession[]
  sets: FitSet[]
}

const KEY = 'ruayyang-fit-v1'
const empty = (): State => ({ templates: [], exercises: [], schedule: emptySchedule(), settings: { ...DEFAULT_SETTINGS }, sessions: [], sets: [] })

function newId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  const b = crypto.getRandomValues(new Uint8Array(16))
  b[6] = (b[6] & 0x0f) | 0x40
  b[8] = (b[8] & 0x3f) | 0x80
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

export class LocalFitRepo implements FitRepo {
  readonly kind = 'local' as const
  private s: State

  constructor(private kv: KV, private images: SlipStore) {
    const raw = kv.getItem(KEY)
    this.s = raw ? { ...empty(), ...JSON.parse(raw) } : empty()
    // ข้อมูลก่อนมี createdAt → ถือว่าเริ่มแผนตอนนี้
    this.s.templates = this.s.templates.map((t) => ({ ...t, createdAt: t.createdAt ?? new Date().toISOString() }))
  }

  async isReady() { return true }

  private save() { this.kv.setItem(KEY, JSON.stringify(this.s)) }
  private clone<T>(v: T): T { return JSON.parse(JSON.stringify(v)) }

  async listTemplates() { return this.clone(this.s.templates) }

  async saveTemplate(t: Omit<FitTemplate, 'id' | 'createdAt'> & { id?: string }) {
    validateTemplate(t)
    const old = t.id ? this.s.templates.find((x) => x.id === t.id) : undefined
    if (t.id && !old) throw new Error('ไม่พบชุดท่านี้')
    const row: FitTemplate = { id: t.id ?? newId(), name: t.name.trim(), sort: t.sort, createdAt: old?.createdAt ?? new Date().toISOString() }
    this.s.templates = [...this.s.templates.filter((x) => x.id !== row.id), row]
    this.save()
    return this.clone(row)
  }

  async deleteTemplate(id: string) {
    const gone = this.s.exercises.filter((e) => e.templateId === id)
    this.s.templates = this.s.templates.filter((t) => t.id !== id)
    this.s.exercises = this.s.exercises.filter((e) => e.templateId !== id)
    for (const d of Object.keys(this.s.schedule)) if (this.s.schedule[Number(d) as Weekday] === id) this.s.schedule[Number(d) as Weekday] = null
    this.s.sessions = this.s.sessions.map((x) => (x.templateId === id ? { ...x, templateId: null } : x))
    this.save()
    return this.dropImages(gone)
  }

  async listExercises() { return this.clone(this.s.exercises) }

  async saveExercise(e: NewFitExercise & { id?: string }) {
    validateExercise(e)
    if (!this.s.templates.some((t) => t.id === e.templateId)) throw new Error('ไม่พบชุดท่าของท่านี้')
    if (e.id && !this.s.exercises.some((x) => x.id === e.id)) throw new Error('ไม่พบท่านี้')
    const row: FitExercise = { ...e, id: e.id ?? newId(), name: e.name.trim() }
    this.s.exercises = [...this.s.exercises.filter((x) => x.id !== row.id), row]
    this.save()
    return this.clone(row)
  }

  async deleteExercise(id: string) {
    const gone = this.s.exercises.filter((e) => e.id === id)
    this.s.exercises = this.s.exercises.filter((e) => e.id !== id)
    this.save()
    return this.dropImages(gone)
  }

  private async dropImages(list: FitExercise[]): Promise<string | null> {
    const paths = list.flatMap((e) => [e.imageStartPath, e.imageEndPath]).filter((p): p is string => !!p)
    const r = await Promise.allSettled(paths.map((p) => this.images.del(p)))
    return r.some((x) => x.status === 'rejected') ? 'ลบท่าแล้ว แต่ลบรูปท่าบางรูปไม่สำเร็จ' : null
  }

  async getSchedule() { return this.clone(this.s.schedule) }

  async setScheduleDay(day: Weekday, templateId: string | null) {
    if (!Number.isInteger(day) || day < 1 || day > 7) throw new Error('วันในสัปดาห์ไม่ถูกต้อง')
    if (templateId !== null && !this.s.templates.some((t) => t.id === templateId)) throw new Error('ไม่พบชุดท่านี้')
    this.s.schedule[day] = templateId
    this.save()
  }

  async getSettings() { return this.clone(this.s.settings) }

  async saveSettings(s: FitSettings) {
    validateSettings(s)
    this.s.settings = { transitionRestSec: s.transitionRestSec, weightsG: [...s.weightsG] }
    this.save()
  }

  async listSessions(from: DateKey, to: DateKey) {
    return this.clone(this.s.sessions.filter((x) => x.date >= from && x.date <= to).sort((a, b) => b.date.localeCompare(a.date)))
  }

  async startSession(s: Omit<FitSession, 'id' | 'endedAt'>) {
    if (this.s.sessions.some((x) => x.date === s.date)) throw new Error('วันนี้เริ่มฝึกไปแล้ว')
    validateSessionTimes(s.startedAt, null)
    const row: FitSession = { ...this.clone(s), id: newId(), endedAt: null }
    this.s.sessions.push(row)
    this.save()
    return this.clone(row)
  }

  async finishSession(id: string, endedAt: string) {
    const x = this.s.sessions.find((v) => v.id === id)
    if (!x) throw new Error('ไม่พบการฝึกนี้')
    if (x.endedAt) return
    validateSessionTimes(x.startedAt, endedAt)
    x.endedAt = endedAt
    this.save()
  }

  async updateSession(id: string, patch: Partial<Pick<FitSession, 'startedAt' | 'endedAt'>>) {
    const x = this.s.sessions.find((v) => v.id === id)
    if (!x) throw new Error('ไม่พบการฝึกนี้')
    const next = { startedAt: patch.startedAt !== undefined ? patch.startedAt : x.startedAt, endedAt: patch.endedAt !== undefined ? patch.endedAt : x.endedAt }
    validateSessionTimes(next.startedAt, next.endedAt)
    x.startedAt = next.startedAt
    x.endedAt = next.endedAt
    this.save()
  }

  async deleteSession(id: string) {
    this.s.sessions = this.s.sessions.filter((x) => x.id !== id)
    this.s.sets = this.s.sets.filter((x) => x.sessionId !== id)
    this.save()
  }

  async listSets(sessionIds: string[]) {
    const ids = new Set(sessionIds)
    return this.clone(this.s.sets.filter((x) => ids.has(x.sessionId)))
  }

  async logSet(s: NewFitSet) {
    validateSet(s)
    if (!this.s.sessions.some((x) => x.id === s.sessionId)) throw new Error('ไม่พบการฝึกนี้')
    const old = this.s.sets.find((x) => x.sessionId === s.sessionId && x.exerciseId === s.exerciseId && x.setNo === s.setNo)
    const row: FitSet = { ...s, id: old?.id ?? newId() }
    this.s.sets = [...this.s.sets.filter((x) => x.id !== row.id), row]
    this.save()
    return this.clone(row)
  }

  async updateSet(id: string, patch: Partial<Pick<FitSet, 'reps' | 'weightG' | 'restUntil'>>) {
    const x = this.s.sets.find((v) => v.id === id)
    if (!x) throw new Error('ไม่พบเซ็ตนี้')
    const next = { ...x, ...patch }
    validateSet(next)
    Object.assign(x, next)
    this.save()
  }

  async deleteSet(id: string) {
    this.s.sets = this.s.sets.filter((x) => x.id !== id)
    this.save()
  }

  // โหมดตัวอย่าง: จำเครื่องไว้ในหน่วยความจำ ส่งแจ้งเตือนจริงไม่ได้ (ไม่มีหลังบ้าน)
  private pushKeys = new Map<string, PushKeys>()
  async savePushSubscription(s: PushKeys) { validatePushKeys(s); this.pushKeys.set(s.endpoint, { ...s }) }
  async deletePushSubscription(endpoint: string) { this.pushKeys.delete(endpoint) }
  async sendTestPush(): Promise<number> { throw new Error('ทดลองแจ้งเตือนได้เฉพาะแอปจริง (โหมดตัวอย่างไม่มีหลังบ้าน)') }

  async uploadImage(file: Blob) {
    const ext = ({ 'image/png': 'png', 'image/webp': 'webp' } as Record<string, string>)[file.type] ?? 'jpg'
    const path = `local/exercises/${newId()}.${ext}`
    await this.images.put(path, file)
    return path
  }

  async imageUrl(path: string) {
    const blob = await this.images.get(path)
    if (!blob) throw new Error('ไม่พบรูปท่า')
    return URL.createObjectURL(blob)
  }

  async deleteImage(path: string) { await this.images.del(path) }
}
