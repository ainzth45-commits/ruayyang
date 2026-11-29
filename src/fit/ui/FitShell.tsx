import { useEffect, useRef, useState } from 'react'
import { CalendarCheck, Check, Dumbbell, ListChecks, Play, Settings2 } from 'lucide-react'
import { activeRest, formatClock, isLive, nextSet, weekdayOf } from '../logic'
import type { FitRepo } from '../repo'
import { FitProvider, useFit } from './FitContext'
import { FitSettingsScreen } from './FitSettingsScreen'
import { HistoryScreen } from './HistoryScreen'
import { TemplatePicker } from './parts'
import { PlanScreen } from './PlanScreen'
import { TodayScreen } from './TodayScreen'
import { WorkoutScreen } from './WorkoutScreen'
import './fit.css'

type Tab = 'today' | 'history' | 'plan' | 'settings'
const TABS: Tab[] = ['today', 'history', 'plan', 'settings']
const tabFromHash = (): Tab => {
  const t = location.hash.replace(/^#fit-/, '') as Tab
  return TABS.includes(t) ? t : 'today'
}

/** โหมด "ฟิตยัง?" — เมนูล่าง: วันนี้ · ประวัติ · [ปุ่มกลาง = หน้าฝึก] · แผน · ตั้งค่า */
export function FitShell({ repo }: { repo: FitRepo }) {
  return <FitProvider repo={repo}><FitFrame /></FitProvider>
}

function FitFrame() {
  const { data, busy, start, todayPick, pickToday } = useFit()
  const [tab, setTab] = useState<Tab>(tabFromHash)
  const [working, setWorking] = useState(false)
  const [picking, setPicking] = useState(false)
  const scroller = useRef<HTMLElement>(null)
  const go = (t: Tab) => {
    if (t === tab) scroller.current?.scrollTo({ top: 0, behavior: 'smooth' })
    history.replaceState(null, '', `#fit-${t}`)
    setTab(t)
  }
  useWakeLock()

  const session = data?.session ?? null
  const scheduledId = data ? data.schedule[weekdayOf(data.today)] : null
  const hasPlanToday = !!scheduledId && !!data?.exercises.some((e) => e.templateId === scheduledId)
  const begin = async (templateId: string) => { if (await start(templateId)) { pickToday(null); setWorking(true) } }
  // บันทึกเองไว้บางท่า (ยังไม่กดเริ่ม) = ปุ่มกลางยังเป็น "เริ่มฝึก" → เริ่มจับเวลา เล่นท่าที่เหลือ
  const quickOnly = !!session && session.startedAt === null && session.endedAt === null
  // ปุ่มกลาง: ยังไม่เริ่ม → เริ่มฝึกตามแผน (วันพัก = เลือกชุด) แล้วเข้าหน้าฝึก · เริ่มแล้ว → เข้าหน้าฝึก
  const center = () => {
    if (!data) return
    if (quickOnly && session) return void begin(session.templateId ?? '')
    if (session) return setWorking(true)
    if (!data.templates.length) return go('plan')
    if (todayPick) return void begin(todayPick)
    if (hasPlanToday && scheduledId) return void begin(scheduledId)
    setPicking(true)
  }
  const centerLabel = !session || quickOnly ? 'เริ่มฝึก' : session.endedAt ? 'สรุปวันนี้' : 'ฝึกต่อ'
  const CenterIcon = !session || quickOnly ? Play : session.endedAt ? Check : Dumbbell

  return (
    <>
      <main className="scroller fit-mode" ref={scroller}>
        {tab === 'today' && <TodayScreen onOpenPlan={() => go('plan')} />}
        {tab === 'history' && <HistoryScreen />}
        {tab === 'plan' && <PlanScreen />}
        {tab === 'settings' && <FitSettingsScreen />}
      </main>
      {!working && <RestBar onOpen={() => setWorking(true)} />}
      <nav className="tabbar fit-tabbar" aria-label="เมนูฟิต">
        <div className="tabbar-inner">
          <TabButton icon={<Dumbbell size={22} strokeWidth={1.5} />} label="วันนี้" active={tab === 'today'} onClick={() => go('today')} />
          <TabButton icon={<CalendarCheck size={22} strokeWidth={1.5} />} label="ประวัติ" active={tab === 'history'} onClick={() => go('history')} />
          <div className="fit-center">
            <button type="button" className={`fab fit-fab${isLive(session) ? ' live' : ''}`} aria-label={`${centerLabel} (หน้าฝึก)`} disabled={busy && (!session || quickOnly)} onClick={center}>
              <CenterIcon size={26} strokeWidth={2} className={CenterIcon === Play ? 'fit-play' : undefined} />
            </button>
            <span className="fit-center-gap" aria-hidden />
            <span className="fit-center-label">{centerLabel}</span>
          </div>
          <TabButton icon={<ListChecks size={22} strokeWidth={1.5} />} label="แผน" active={tab === 'plan'} onClick={() => go('plan')} />
          <TabButton icon={<Settings2 size={22} strokeWidth={1.5} />} label="ตั้งค่า" active={tab === 'settings'} onClick={() => go('settings')} />
        </div>
      </nav>
      {working && <WorkoutScreen onClose={() => setWorking(false)} />}
      {picking && <TemplatePicker scheduledId={scheduledId} onClose={() => setPicking(false)} onPick={(id) => { setPicking(false); void begin(id) }} />}
    </>
  )
}

function TabButton(props: { icon: React.ReactNode; label: string; active: boolean; onClick: () => void }) {
  return <button className="tab" aria-current={props.active ? 'page' : undefined} onClick={props.onClick}>{props.icon}{props.label}</button>
}

/** กันจอดับระหว่างฝึก (Screen Wake Lock) — ถูกปล่อยเมื่อสลับแอป จึงขอใหม่ทุกครั้งที่กลับมา */
function useWakeLock() {
  const { data } = useFit()
  const training = isLive(data?.session)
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

/** แถบพักลอยเหนือเมนู ตอนออกจากหน้าฝึกมาดูหน้าอื่น — แตะเพื่อกลับหน้าฝึก */
function RestBar({ onOpen }: { onOpen: () => void }) {
  const { data, now, busy, shiftRest, skipRest } = useFit()
  if (!data?.session) return null
  const rest = activeRest(data.session, data.sets, now)
  if (!rest) return null
  const next = nextSet(data.session.plan, data.sets)
  const left = (rest.untilMs - now) / 1000
  return (
    <div className="fit-restbar" role="timer" aria-live="off">
      <button type="button" className="fit-restbar-main" onClick={onOpen} aria-label="กลับหน้าฝึก">
        <span className="t num">{formatClock(left)}</span>
        <span className="lbl"><b>{next ? 'พักอยู่' : 'พักสุดท้าย'}</b>{next ? `ต่อไป: ${next.exercise.name} เซ็ต ${next.setNo}` : 'หมดเวลา = จบการฝึก'}</span>
      </button>
      <button type="button" disabled={busy} onClick={() => void shiftRest(30)}>+30</button>
      <button type="button" className="skip" disabled={busy} onClick={() => void skipRest()}>ข้าม</button>
      <span className="bar"><i style={{ transform: `scaleX(${Math.max(0, Math.min(1, left / rest.totalSec))})` }} /></span>
    </div>
  )
}
