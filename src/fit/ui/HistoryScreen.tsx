import { useEffect, useState } from 'react'
import { addDays, bangkokToday, dateLabel, daysInMonth, monthOf } from '../../domain/month'
import type { DateKey, MonthKey } from '../../domain/types'
import { MonthSwitcher } from '../../ui/components/MonthSwitcher'
import { PageHeader } from '../../ui/components/PageHeader'
import { Sheet } from '../../ui/components/Sheet'
import { useApp } from '../../ui/store'
import { dayStatus, elapsedMs, formatDuration, formatKg, planStart, progress, setsOf, weekdayOf, weekSummary, type DayKind } from '../logic'
import type { FitSession, FitSet } from '../types'
import { useFit } from './FitContext'
import { ExName } from './parts'

const LABEL: Record<DayKind, string> = { full: 'ครบตามแผน', partial: 'ทำบางส่วน', missed: 'ไม่ได้ฝึก', rest: 'วันพัก', today: 'วันนี้', upcoming: 'ยังไม่ถึง', none: 'ก่อนเริ่มแผน' }

export function HistoryScreen() {
  const { data, repo } = useFit()
  const { toast } = useApp()
  const [month, setMonth] = useState<MonthKey>(() => monthOf(data?.today ?? bangkokToday()))
  const [loaded, setLoaded] = useState<{ month: MonthKey; sessions: FitSession[]; sets: FitSet[] } | null>(null)
  const [open, setOpen] = useState<DateKey | null>(null)

  // โหลดทั้งเดือน + เผื่อหัว/ท้ายสัปดาห์ (ปฏิทินเริ่มจันทร์) · โหลดใหม่เมื่อข้อมูลวันนี้เปลี่ยน
  const first = `${month}-01`
  const gridStart = addDays(first, 1 - weekdayOf(first))
  const gridEnd = addDays(`${month}-${String(daysInMonth(month)).padStart(2, '0')}`, 7 - weekdayOf(`${month}-${String(daysInMonth(month)).padStart(2, '0')}`))
  useEffect(() => {
    let alive = true
    repo.listSessions(addDays(gridStart, -7), gridEnd)
      .then(async (sessions) => ({ sessions, sets: await repo.listSets(sessions.map((s) => s.id)) }))
      .then((r) => alive && setLoaded({ month, ...r }))
      .catch((e: Error) => alive && toast(e.message || 'โหลดประวัติไม่สำเร็จ', 'error'))
    return () => { alive = false }
  }, [repo, month, gridStart, gridEnd, data, toast])

  if (!data) return <div className="page"><div className="loading"><div className="spinner" /></div></div>
  const { today, schedule, templates } = data
  const sessions = loaded?.month === month ? loaded.sessions : []
  const sets = loaded?.month === month ? loaded.sets : []
  // สรุปสัปดาห์นี้ใช้ข้อมูลล่าสุดจาก context (มีวันนี้แน่นอน)
  const weekSessions = [...data.pastSessions, ...(data.session ? [data.session] : [])]
  const since = planStart(templates, [...weekSessions, ...sessions])
  const week = weekSummary(today, schedule, weekSessions, [...data.pastSets, ...data.sets], since)
  const R = 29
  const C = 2 * Math.PI * R
  const ratio = week.plannedDays ? Math.min(1, week.trainedDays / week.plannedDays) : 0

  const days: DateKey[] = []
  for (let d = gridStart; d <= gridEnd; d = addDays(d, 1)) days.push(d)
  const status = (d: DateKey) => {
    const s = sessions.find((x) => x.date === d)
    return { s, st: dayStatus(d, today, schedule, s, s ? sets.filter((x) => x.sessionId === s.id) : [], since) }
  }

  return (
    <div className="page">
      <PageHeader eyebrow="02 — History" title="ทำตามแผนไหม?" />
      <div className="panel fit-week-card">
        <span className="fit-ring">
          <svg viewBox="0 0 70 70" width="70" height="70" aria-hidden>
            <circle cx="35" cy="35" r={R} fill="none" stroke="#efede8" strokeWidth="6" />
            <circle cx="35" cy="35" r={R} fill="none" stroke="var(--holo)" strokeWidth="6" strokeLinecap="round" strokeDasharray={C} strokeDashoffset={C * (1 - ratio)} transform="rotate(-90 35 35)" />
          </svg>
          <b className="num">{week.trainedDays}/{week.plannedDays}</b>
        </span>
        <div>
          <h3>สัปดาห์นี้ฝึกแล้ว {week.trainedDays} จาก {week.plannedDays} วัน</h3>
          <p>{dateLabel(week.start)} – {dateLabel(addDays(week.start, 6))} · เซ็ต {week.setsDone}/{week.setsPlanned || 0}</p>
        </div>
      </div>

      <div className="title-row" style={{ margin: '20px 0 10px' }}><div className="section-head" style={{ margin: 0, flex: 1 }}><h2>ปฏิทิน</h2></div><MonthSwitcher month={month} onChange={setMonth} /></div>
      <div className="fit-cal" role="grid" aria-label="ปฏิทินการฝึก">
        {['จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส', 'อา'].map((h) => <span key={h} className="h">{h}</span>)}
        {days.map((d) => {
          const { s, st } = status(d)
          const inMonth = monthOf(d) === month
          return (
            <button key={d} type="button" className={`d ${st.kind}${d === today ? ' is-today' : ''}${inMonth ? '' : ' out'}${st.swapped ? ' swapped' : ''}`}
              aria-label={`${dateLabel(d)}: ${LABEL[st.kind]}${st.swapped ? ' (เล่นแทน/ชดเชย)' : ''}`} onClick={() => (s || st.kind === 'missed') && setOpen(d)}>
              <span className="num">{Number(d.slice(8))}</span><i />
            </button>
          )
        })}
      </div>
      <div className="fit-legend">
        <span><i className="full" />ครบ</span><span><i className="partial" />บางส่วน</span><span><i className="missed" />ไม่ได้ฝึก</span><span><i className="rest" />พัก</span><span><i className="swapped" />เล่นแทน</span>
      </div>

      {open && (() => {
        const { s, st } = status(open)
        const planned = templates.find((t) => t.id === st.scheduledTemplateId)?.name
        const mySets = s ? sets.filter((x) => x.sessionId === s.id) : []
        const p = s ? progress(s.plan, mySets) : null
        return (
          <Sheet title={dateLabel(open)} onClose={() => setOpen(null)}>
            <p className="fit-day-head">{LABEL[st.kind]}{planned ? ` · แผน: ${planned}` : ' · แผน: วันพัก'}{s && s.plan.name !== planned ? ` · เล่น: ${s.plan.name}` : ''}</p>
            {s && p && <p className="muted" style={{ marginTop: 0 }}>ใช้เวลา <b className="num">{formatDuration(elapsedMs(s, Date.now()))}</b> · เซ็ต {p.done}/{p.planned}</p>}
            {s?.plan.exercises.map((e) => {
              const list = setsOf(mySets, e.id)
              return (
                <div key={e.id} className="fit-day-row">
                  <b><ExName name={e.name} /></b>
                  <span className="num">{list.length ? list.map((x) => `${x.weightG === null ? 'BW' : formatKg(x.weightG)}×${x.reps}`).join(' · ') : '—'}</span>
                </div>
              )
            })}
            {!s && <p className="muted">วันนั้นไม่ได้บันทึกการฝึก</p>}
          </Sheet>
        )
      })()}
    </div>
  )
}
