import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { addDays, bangkokToday } from '../../domain/month'
import type { DateKey } from '../../domain/types'
import { useApp } from '../../ui/store'
import { play } from '../../ui/sound'
import { activeRest, DEFAULT_SETTINGS, emptySchedule, isLive, progress, resolveEnd, restAfter, setsSinceStart, snapshotPlan, sortExercises, sortTemplates } from '../logic'
import { getTodayPick, isTickOn, setTodayPick } from '../prefs'
import { badgeCount, syncBadge } from '../push'
import type { FitRepo } from '../repo'
import type { FitExercise, FitSchedule, FitSession, FitSet, FitSettings, FitTemplate, Grams } from '../types'

/** ย้อนดู "ครั้งก่อน" ได้ไกลสุดกี่วัน */
const HISTORY_DAYS = 120

export interface FitData {
  today: DateKey
  templates: FitTemplate[]
  exercises: FitExercise[]
  schedule: FitSchedule
  settings: FitSettings
  session: FitSession | null
  sets: FitSet[]
  /** การฝึกก่อนหน้าวันนี้ (ไว้หา "ครั้งก่อน") */
  pastSessions: FitSession[]
  pastSets: FitSet[]
}

interface Ctx {
  repo: FitRepo
  data: FitData | null
  now: number
  busy: boolean
  /** ชุดที่เลือกเล่นแทนวันนี้ (ยังไม่เริ่มฝึก) — null = ตามแผน */
  todayPick: string | null
  pickToday: (templateId: string | null) => void
  /** เวลาที่พักเพิ่งหมดเอง (ไม่ใช่กดข้าม) — หน้าฝึกใช้เล่นแอนิเมชันเปลี่ยนสี */
  restDoneAt: number | null
  reload: () => Promise<void>
  /** ห่อ action: กันกดซ้ำ · toast error · โหลดใหม่ */
  act: <T>(fn: () => Promise<T>, okText?: string) => Promise<T | undefined>
  start: (templateId: string) => Promise<boolean>
  cancel: () => Promise<void>
  logSet: (exerciseId: string, setNo: number, reps: number, weightG: Grams | null) => Promise<void>
  /**
   * บันทึกท่าที่เล่นเองระหว่างวัน (ไม่กดเริ่มฝึก ไม่จับเวลา ไม่มีพัก) — rows = ทุกเซ็ตของท่านี้ที่เล่นแล้ว
   * เซ็ตที่ไม่อยู่ใน rows ถูกลบ · ครบทุกท่า = นับว่าฝึกแล้ว (จุดแดงหาย)
   * templateId = ชุดของวันนี้ ใช้ตอนยังไม่มีการฝึกวันนี้
   */
  quickLog: (templateId: string, exerciseId: string, rows: QuickRow[]) => Promise<boolean>
  deleteSet: (id: string) => Promise<void>
  shiftRest: (deltaSec: number) => Promise<void>
  skipRest: () => Promise<void>
  finish: () => Promise<void>
}

export interface QuickRow { setNo: number; reps: number; weightG: Grams | null }

const C = createContext<Ctx | null>(null)

export function useFit(): Ctx {
  const v = useContext(C)
  if (!v) throw new Error('useFit นอก FitProvider')
  return v
}

export function FitProvider({ repo, children }: { repo: FitRepo; children: ReactNode }) {
  const { toast } = useApp()
  const [data, setData] = useState<FitData | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const [busy, setBusy] = useState(false)
  const [restDoneAt, setRestDoneAt] = useState<number | null>(null)
  // ชุดที่เลือกเล่นแทนวันนี้: จำในหน่วยความจำ (ใช้ได้แม้ storage ใช้ไม่ได้) + บันทึกลงเครื่องถ้าทำได้
  const [pick, setPick] = useState<{ date: string; templateId: string } | null>(() => {
    const today = bangkokToday()
    const id = getTodayPick(today)
    return id ? { date: today, templateId: id } : null
  })
  const busyRef = useRef(false)
  const dataRef = useRef<FitData | null>(null)
  dataRef.current = data

  const reload = useCallback(async () => {
    const today = bangkokToday()
    const [templates, exercises, schedule, settings, sessions] = await Promise.all([
      repo.listTemplates(), repo.listExercises(), repo.getSchedule(), repo.getSettings(), repo.listSessions(addDays(today, -HISTORY_DAYS), today),
    ])
    const all = await repo.listSets(sessions.map((s) => s.id))
    // การฝึกวันก่อนที่ลืมกดจบ (แอปปิดไปก่อนครบ 45 นาที) → ปิดให้ตามกติกาเดียวกัน ไม่ให้เวลาบวม
    for (const s of sessions) {
      if (s.date >= today || s.endedAt) continue
      const end = resolveEnd(s, all.filter((x) => x.sessionId === s.id), Date.now())
      if (!end) continue
      await repo.finishSession(s.id, end).then(() => { s.endedAt = end }, () => {})
    }
    const session = sessions.find((s) => s.date === today) ?? null
    setData({
      today,
      templates: sortTemplates(templates),
      exercises: sortExercises(exercises),
      schedule: schedule ?? emptySchedule(),
      settings: settings ?? DEFAULT_SETTINGS,
      session,
      sets: session ? all.filter((s) => s.sessionId === session.id) : [],
      pastSessions: sessions.filter((s) => s.date < today),
      pastSets: all.filter((s) => s.sessionId !== session?.id),
    })
    // ตัวเลขบนไอคอน: กดเริ่มฝึก/บันทึกเองครบแล้วโหลดใหม่ → วันนี้นับว่าฝึกแล้ว → เป็น 0 (หาย)
    void syncBadge(badgeCount(templates, schedule ?? emptySchedule(), sessions))
  }, [repo])

  useEffect(() => {
    reload().catch((e: Error) => toast(e.message || 'โหลดข้อมูลการฝึกไม่สำเร็จ', 'error'))
    // กลับเข้าแอป/ข้ามเที่ยงคืน → โหลดใหม่ให้ "วันนี้" ถูกวัน
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return
      setNow(Date.now())
      if (dataRef.current && dataRef.current.today !== bangkokToday()) reload().catch(() => {})
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [reload, toast])

  const act = useCallback(async <T,>(fn: () => Promise<T>, okText?: string): Promise<T | undefined> => {
    if (busyRef.current) return undefined
    busyRef.current = true
    setBusy(true)
    try {
      const r = await fn()
      await reload()
      if (okText) toast(okText)
      return r
    } catch (e) {
      play('error')
      toast((e as Error).message || 'ทำรายการไม่สำเร็จ', 'error')
      await reload().catch(() => {})
      return undefined
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }, [reload, toast])

  // นาฬิกา: เดินเฉพาะตอนกำลังฝึก · ตรวจพักหมด (เล่นเสียง) และจบการฝึกอัตโนมัติ
  const session = data?.session ?? null
  const sets = data?.sets
  const ticking = isLive(session)
  const restWas = useRef<number | null>(null)
  const lastSec = useRef<number | null>(null)
  const ending = useRef(false)
  useEffect(() => {
    if (!ticking) { restWas.current = null; return }
    const id = window.setInterval(() => setNow(Date.now()), 250)
    return () => window.clearInterval(id)
  }, [ticking])
  useEffect(() => {
    if (!session || !isLive(session) || !sets) return
    const rest = activeRest(session, sets, now)
    const prevUntil = restWas.current
    restWas.current = rest?.untilMs ?? null
    // นับถอยหลังด้วยเสียงทุกวินาที (3 วิสุดท้ายเสียงสูง) — เฉพาะตอนแอปเปิดอยู่
    const sec = rest ? Math.ceil((rest.untilMs - now) / 1000) : null
    if (sec !== null && lastSec.current !== null && sec !== lastSec.current && sec > 0 && document.visibilityState === 'visible' && isTickOn()) play(sec <= 3 ? 'tickHi' : 'tick')
    lastSec.current = sec
    // พักเพิ่งหมดเองตอนแอปเปิดอยู่ (ไม่ใช่กดข้าม/กลับมาเปิดทีหลังเป็นนาที) → เสียงยาว + สัญญาณให้หน้าฝึกเปลี่ยนสี
    if (prevUntil !== null && !rest && now - prevUntil < 3000 && now >= prevUntil) {
      play('rest')
      setRestDoneAt(now)
    }
    const end = resolveEnd(session, sets, now)
    if (end && !ending.current) {
      ending.current = true
      repo.finishSession(session.id, end).then(reload).catch((e: Error) => toast(e.message, 'error')).finally(() => { ending.current = false })
    }
  }, [now, session, sets, repo, reload, toast])

  const start = async (templateId: string) => (await act(async () => {
    const d = dataRef.current
    if (!d) return false
    // บันทึกเองไว้แล้ว (ยังไม่กดเริ่ม) → เริ่มจับเวลาตอนนี้ เล่นท่าที่เหลือตามแผนเดิมของวันนี้
    if (d.session) {
      if (d.session.startedAt !== null) return true
      if (d.session.endedAt !== null) throw new Error('วันนี้บันทึกครบทุกท่าแล้ว')
      await repo.updateSession(d.session.id, { startedAt: new Date().toISOString() })
      play('save')
      return true
    }
    const template = d.templates.find((t) => t.id === templateId)
    if (!template) throw new Error('ไม่พบชุดท่านี้')
    const list = d.exercises.filter((e) => e.templateId === templateId)
    if (!list.length) throw new Error('ชุดนี้ยังไม่มีท่า เพิ่มท่าในหน้าแผนก่อน')
    await repo.startSession({ date: bangkokToday(), templateId, plan: snapshotPlan(template, list), startedAt: new Date().toISOString() })
    play('save')
    return true
  })) === true

  const cancel = () => act(async () => {
    const d = dataRef.current
    if (!d?.session || d.session.startedAt === null) return
    if (setsSinceStart(d.session, d.sets).length) throw new Error('บันทึกเซ็ตไปแล้ว ยกเลิกไม่ได้ ใช้ปุ่มจบวันนี้แทน')
    // มีท่าที่บันทึกเองไว้ก่อน → กลับเป็นบันทึกเอง (เก็บท่าเดิม) · ไม่มี = ลบทิ้ง
    if (d.sets.length) await repo.updateSession(d.session.id, { startedAt: null })
    else await repo.deleteSession(d.session.id)
  })

  const logSet = (exerciseId: string, setNo: number, reps: number, weightG: Grams | null) => act(async () => {
    const d = dataRef.current
    if (!d?.session || d.session.startedAt === null) throw new Error('กดเริ่มฝึกก่อนนะ')
    const old = d.sets.find((s) => s.exerciseId === exerciseId && s.setNo === setNo)
    if (old) {
      await repo.updateSet(old.id, { reps, weightG })
      play('save')
      return
    }
    if (d.session.endedAt) throw new Error('จบการฝึกวันนี้แล้ว แก้ได้เฉพาะเซ็ตที่บันทึกไว้')
    const at = Date.now()
    const draft: FitSet = { id: 'new', sessionId: d.session.id, exerciseId, setNo, reps, weightG, loggedAt: new Date(at).toISOString(), restUntil: null }
    const rest = restAfter(d.session.plan, [...d.sets, draft], exerciseId, d.settings)
    await repo.logSet({ ...draft, restUntil: new Date(at + rest.sec * 1000).toISOString() })
    play('coin')
  })

  const quickLog = async (templateId: string, exerciseId: string, rows: QuickRow[]) => (await act(async () => {
    const d = dataRef.current
    if (!d) return false
    let session = d.session
    if (session && session.startedAt !== null) throw new Error(session.endedAt ? 'จบการฝึกวันนี้แล้ว แก้ได้ในหน้าฝึก' : 'กำลังฝึกอยู่ บันทึกในหน้าฝึกนะ')
    const mine = session ? d.sets.filter((s) => s.exerciseId === exerciseId) : []
    if (!session) {
      if (!rows.length) return true
      const template = d.templates.find((t) => t.id === templateId)
      if (!template) throw new Error('ไม่พบชุดท่านี้')
      const list = d.exercises.filter((e) => e.templateId === templateId)
      session = await repo.startSession({ date: bangkokToday(), templateId, plan: snapshotPlan(template, list), startedAt: null })
    }
    const ex = session.plan.exercises.find((e) => e.id === exerciseId)
    if (!ex) throw new Error('ไม่พบท่านี้ในโปรแกรมวันนี้')
    if (rows.some((r) => r.setNo < 1 || r.setNo > ex.sets) || new Set(rows.map((r) => r.setNo)).size !== rows.length) throw new Error('ลำดับเซ็ตไม่ถูกต้อง')
    const at = new Date().toISOString()
    for (const r of rows) {
      const old = mine.find((s) => s.setNo === r.setNo)
      if (!old) await repo.logSet({ sessionId: session.id, exerciseId, setNo: r.setNo, reps: r.reps, weightG: r.weightG, loggedAt: at, restUntil: null })
      else if (old.reps !== r.reps || old.weightG !== r.weightG) await repo.updateSet(old.id, { reps: r.reps, weightG: r.weightG })
    }
    for (const old of mine) if (!rows.some((r) => r.setNo === old.setNo)) await repo.deleteSet(old.id)
    // นับจากฐานข้อมูลจริงหลังบันทึก: ไม่เหลือเซ็ต = ไม่มีการฝึกวันนี้ · ครบทุกท่า = จบ (จุดแดงหาย) · กลับไม่ครบ = ล้างเวลาจบ
    const all = await repo.listSets([session.id])
    if (!all.length) {
      await repo.deleteSession(session.id)
      play('delete')
      return true
    }
    const p = progress(session.plan, all)
    const complete = p.done >= p.planned
    if (complete && !session.endedAt) await repo.updateSession(session.id, { endedAt: at })
    if (!complete && session.endedAt) await repo.updateSession(session.id, { endedAt: null })
    play(complete && !session.endedAt ? 'kaching' : 'coin')
    return true
  })) === true

  const deleteSet = (id: string) => act(async () => { await repo.deleteSet(id); play('delete') })

  const shiftRest = (deltaSec: number) => act(async () => {
    const d = dataRef.current
    if (!d?.session) return
    const rest = activeRest(d.session, d.sets, Date.now())
    if (!rest) return
    const until = Math.max(Date.now(), rest.untilMs + deltaSec * 1000)
    await repo.updateSet(rest.set.id, { restUntil: new Date(until).toISOString() })
  })

  const skipRest = () => act(async () => {
    const d = dataRef.current
    if (!d?.session) return
    const rest = activeRest(d.session, d.sets, Date.now())
    if (!rest) return
    await repo.updateSet(rest.set.id, { restUntil: new Date().toISOString() })
  })

  const finish = () => act(async () => {
    const d = dataRef.current
    if (!d?.session || !isLive(d.session) || d.session.startedAt === null) return
    const at = Date.now()
    // กำลังพักหลังเซ็ตสุดท้ายแล้วกดจบ = ข้ามพักครั้งสุดท้าย
    const rest = activeRest(d.session, d.sets, at)
    if (rest) await repo.updateSet(rest.set.id, { restUntil: new Date(at).toISOString() })
    await repo.finishSession(d.session.id, new Date(Math.max(at, Date.parse(d.session.startedAt))).toISOString())
    play('kaching')
  })

  // ชุดที่เลือกไว้ต้องยังมีอยู่จริง (ถูกลบไปแล้ว = กลับไปตามแผน)
  const rawPick = data && pick?.date === data.today ? pick.templateId : null
  const todayPick = rawPick && data?.templates.some((t) => t.id === rawPick) ? rawPick : null
  const pickToday = (templateId: string | null) => {
    if (!data) return
    setTodayPick(data.today, templateId)
    setPick(templateId ? { date: data.today, templateId } : null)
  }

  return (
    <C.Provider value={{ repo, data, now, busy, restDoneAt, todayPick, pickToday, reload, act, start, cancel, logSet, quickLog, deleteSet, shiftRest, skipRest, finish }}>
      {children}
    </C.Provider>
  )
}
