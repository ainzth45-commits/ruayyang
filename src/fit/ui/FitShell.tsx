import { useEffect, useRef, useState } from 'react'
import { CalendarCheck, Dumbbell, ListChecks, Settings2, Timer, X } from 'lucide-react'
import { createPortal } from 'react-dom'
import { activeRest, defaultWeight, elapsedMs, formatClock, formatDuration, formatKg, nextSet, previousFor, repsLabel } from '../logic'
import type { FitRepo } from '../repo'
import { FitProvider, useFit } from './FitContext'
import { FitSettingsScreen } from './FitSettingsScreen'
import { HistoryScreen } from './HistoryScreen'
import { PlanScreen } from './PlanScreen'
import { TodayScreen } from './TodayScreen'
import './fit.css'

type Tab = 'today' | 'history' | 'plan' | 'settings'
const TABS: Tab[] = ['today', 'history', 'plan', 'settings']
const tabFromHash = (): Tab => {
  const t = location.hash.replace(/^#fit-/, '') as Tab
  return TABS.includes(t) ? t : 'today'
}

/** โหมด "ฟิตยัง?" — มีเมนูล่างของตัวเอง แยกจากแอปเงินทั้งหมด */
export function FitShell({ repo }: { repo: FitRepo }) {
  return <FitProvider repo={repo}><FitFrame /></FitProvider>
}

function FitFrame() {
  const [tab, setTab] = useState<Tab>(tabFromHash)
  const [timerOpen, setTimerOpen] = useState(false)
  const scroller = useRef<HTMLElement>(null)
  const go = (t: Tab) => {
    if (t === tab) scroller.current?.scrollTo({ top: 0, behavior: 'smooth' })
    history.replaceState(null, '', `#fit-${t}`)
    setTab(t)
  }
  useWakeLock()
  return (
    <>
      <main className="scroller fit-mode" ref={scroller}>
        {tab === 'today' && <TodayScreen onOpenPlan={() => go('plan')} />}
        {tab === 'history' && <HistoryScreen />}
        {tab === 'plan' && <PlanScreen />}
        {tab === 'settings' && <FitSettingsScreen />}
      </main>
      <RestBar onOpen={() => setTimerOpen(true)} />
      <nav className="tabbar fit-tabbar" aria-label="เมนูฟิต">
        <div className="tabbar-inner">
          <TabButton icon={<Dumbbell size={22} strokeWidth={1.5} />} label="วันนี้" active={tab === 'today'} onClick={() => go('today')} />
          <TabButton icon={<CalendarCheck size={22} strokeWidth={1.5} />} label="ประวัติ" active={tab === 'history'} onClick={() => go('history')} />
          <button className="fab fit-fab" aria-label="นาฬิกาพัก" onClick={() => setTimerOpen(true)}><Timer size={26} strokeWidth={1.8} /></button>
          <TabButton icon={<ListChecks size={22} strokeWidth={1.5} />} label="แผน" active={tab === 'plan'} onClick={() => go('plan')} />
          <TabButton icon={<Settings2 size={22} strokeWidth={1.5} />} label="ตั้งค่า" active={tab === 'settings'} onClick={() => go('settings')} />
        </div>
      </nav>
      {timerOpen && <RestOverlay onClose={() => setTimerOpen(false)} onGoToday={() => { setTimerOpen(false); go('today') }} />}
    </>
  )
}

function TabButton(props: { icon: React.ReactNode; label: string; active: boolean; onClick: () => void }) {
  return <button className="tab" aria-current={props.active ? 'page' : undefined} onClick={props.onClick}>{props.icon}{props.label}</button>
}

/** กันจอดับระหว่างฝึก (Screen Wake Lock) — ถูกปล่อยเมื่อสลับแอป จึงขอใหม่ทุกครั้งที่กลับมา */
function useWakeLock() {
  const { data } = useFit()
  const training = !!data?.session && !data.session.endedAt
  useEffect(() => {
    const nav = navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> } }
    if (!training || !nav.wakeLock) return
    let lock: { release: () => Promise<void> } | null = null
    let alive = true
    const request = () => {
      if (document.visibilityState !== 'visible') return
      nav.wakeLock!.request('screen').then((l) => { if (alive) lock = l; else void l.release().catch(() => {}) }, () => {})
    }
    request()
    document.addEventListener('visibilitychange', request)
    return () => {
      alive = false
      document.removeEventListener('visibilitychange', request)
      void lock?.release().catch(() => {})
    }
  }, [training])
}

/** แถบพักลอยเหนือเมนู — เห็นได้ทุกแท็บ */
function RestBar({ onOpen }: { onOpen: () => void }) {
  const { data, now, busy, shiftRest, skipRest } = useFit()
  if (!data?.session) return null
  const rest = activeRest(data.session, data.sets, now)
  if (!rest) return null
  const next = nextSet(data.session.plan, data.sets)
  const left = (rest.untilMs - now) / 1000
  return (
    <div className="fit-restbar" role="timer" aria-live="off">
      <button type="button" className="fit-restbar-main" onClick={onOpen} aria-label="เปิดนาฬิกาพักเต็มจอ">
        <span className="t num">{formatClock(left)}</span>
        <span className="lbl"><b>{next ? 'พักอยู่' : 'พักสุดท้าย'}</b>{next ? `ต่อไป: ${next.exercise.name} เซ็ต ${next.setNo}` : 'หมดเวลา = จบการฝึก'}</span>
      </button>
      <button type="button" disabled={busy} onClick={() => void shiftRest(30)}>+30</button>
      <button type="button" className="skip" disabled={busy} onClick={() => void skipRest()}>ข้าม</button>
      <span className="bar"><i style={{ transform: `scaleX(${Math.max(0, Math.min(1, left / rest.totalSec))})` }} /></span>
    </div>
  )
}

/** นาฬิกาพักเต็มจอ: ตัวเลขใหญ่อ่านจากระยะแขน · บอกเซ็ตต่อไปและน้ำหนักที่ต้องปรับดัมเบล */
function RestOverlay({ onClose, onGoToday }: { onClose: () => void; onGoToday: () => void }) {
  const { data, now, busy, shiftRest, skipRest } = useFit()
  const session = data?.session ?? null
  const rest = session ? activeRest(session, data!.sets, now) : null
  const next = session && !session.endedAt ? nextSet(session.plan, data!.sets) : null
  const left = rest ? (rest.untilMs - now) / 1000 : 0
  const R = 52
  const C = 2 * Math.PI * R
  const ratio = rest ? Math.max(0, Math.min(1, left / rest.totalSec)) : 0
  // น้ำหนักที่จะเลือกไว้ให้ในเซ็ตต่อไป — บอกล่วงหน้าให้หมุนดัมเบลรอระหว่างพัก
  const nextWeight = next && data ? defaultWeight(next.exercise, next.setNo, data.sets, previousFor(next.exercise.id, data.pastSessions, data.pastSets, data.today)) : null
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return createPortal(
    <div className="fit-timer" role="dialog" aria-modal="true" aria-label="นาฬิกาพัก">
      <div className="fit-timer-top">
        <button type="button" className="fit-timer-x" onClick={onClose} aria-label="ปิดนาฬิกาพัก"><X size={20} /></button>
        <b>{rest ? 'พักระหว่างเซ็ต' : session && !session.endedAt ? 'ไม่ได้พักอยู่' : 'นาฬิกาพัก'}</b>
        <span className="num">{session ? formatDuration(elapsedMs(session, now)) : ''}</span>
      </div>
      <div className="fit-timer-ring">
        <svg viewBox="0 0 120 120" aria-hidden>
          <defs><linearGradient id="fit-rest-grad" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#ecd29b" /><stop offset=".55" stopColor="#c79b4c" /><stop offset="1" stopColor="#2a98a6" /></linearGradient></defs>
          <circle cx="60" cy="60" r={R} fill="none" stroke="#25272b" strokeWidth="7" />
          <circle cx="60" cy="60" r={R} fill="none" stroke="url(#fit-rest-grad)" strokeWidth="7" strokeLinecap="round" strokeDasharray={C} strokeDashoffset={C * (1 - ratio)} transform="rotate(-90 60 60)" />
        </svg>
        <div className="fit-timer-center"><div className="big num">{formatClock(left)}</div><small>REST</small></div>
      </div>
      {rest ? (
        <div className="fit-timer-btns">
          <button type="button" disabled={busy} onClick={() => void shiftRest(-15)}>− 15 วิ</button>
          <button type="button" disabled={busy} onClick={() => void shiftRest(30)}>+ 30 วิ</button>
          <button type="button" className="skip" disabled={busy} onClick={() => { void skipRest(); onClose() }}>{next ? 'พร้อมแล้ว · ข้ามพัก' : 'ข้ามพัก · จบการฝึก'}</button>
        </div>
      ) : (
        <div className="fit-timer-btns">
          <button type="button" className="skip" onClick={onGoToday}>{session ? 'กลับไปหน้าวันนี้' : 'ไปหน้าวันนี้เพื่อเริ่มฝึก'}</button>
        </div>
      )}
      {next && (
        <div className="fit-timer-next">
          <div><small>{rest && rest.set.exerciseId !== next.exercise.id ? 'เปลี่ยนท่า · ต่อไป' : 'เซ็ตต่อไป'}</small><b>{next.exercise.name} · เซ็ต {next.setNo}/{next.exercise.sets}</b></div>
          <span className="num">{nextWeight !== null ? `${formatKg(nextWeight)} กก. · ` : ''}{repsLabel(next.exercise)}</span>
        </div>
      )}
      <p className="fit-timer-note">{session && !session.endedAt ? 'ระหว่างฝึกจอจะไม่ดับ · พักหมดมีเสียงเตือน (ตอนแอปเปิดอยู่)' : ''}</p>
    </div>,
    document.body,
  )
}
