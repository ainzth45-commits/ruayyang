import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronDown, ListOrdered, Volume2, VolumeX } from 'lucide-react'
import { ConfirmButton, Sheet } from '../../ui/components/Sheet'
import { activeRest, defaultWeight, elapsedMs, formatClock, formatDuration, formatKg, previousFor, progress, repChoices, setsOf, targetLabel, targetSet } from '../logic'
import { isTickOn, setTickOn } from '../prefs'
import type { FitSet, Grams, PlannedExercise } from '../types'
import { useFit } from './FitContext'
import { ExerciseImage, ExName } from './parts'
import { SetSheet } from './SetSheet'

/**
 * หน้าฝึก (ปุ่มกลาง) — ทีละขั้น: เห็นรูปท่า → แตะจำนวนครั้ง → พัก (นับถอยหลัง + เสียงทุกวินาที)
 * → หมดเวลามีเสียงยาว + ปาดสี → ขึ้นเซ็ต/ท่าต่อไปเอง
 */
export function WorkoutScreen({ onClose }: { onClose: () => void }) {
  const { data, now, busy, restDoneAt, logSet, deleteSet, shiftRest, skipRest, finish } = useFit()
  const [focus, setFocus] = useState<string | null>(null)
  const [choosing, setChoosing] = useState(false)
  const [tick, setTick] = useState(isTickOn())
  const [sweep, setSweep] = useState(false)
  const [editing, setEditing] = useState<{ exercise: PlannedExercise; setNo: number } | null>(null)

  // Esc ปิดหน้าฝึก — ยกเว้นตอนมีแผ่นเปิดทับอยู่ (Esc ปิดแผ่นนั้นก่อน)
  const sheetOpen = choosing || editing !== null
  useEffect(() => {
    if (sheetOpen) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, sheetOpen])
  // พักหมดเอง → ปาดสีทั้งจอ แล้วขึ้นเซ็ตต่อไป
  useEffect(() => {
    if (!restDoneAt || Date.now() - restDoneAt > 2000) return
    setSweep(true)
    const t = window.setTimeout(() => setSweep(false), 1100)
    return () => window.clearTimeout(t)
  }, [restDoneAt])

  const session = data?.session ?? null
  const sets = data?.sets ?? []
  const target = session && !session.endedAt ? targetSet(session.plan, sets, focus) : null
  const rest = session ? activeRest(session, sets, now) : null
  const p = session ? progress(session.plan, sets) : { done: 0, planned: 0 }
  const liveOf = (id: string) => data?.exercises.find((e) => e.id === id) ?? null
  const prevOf = (id: string) => (data ? previousFor(id, data.pastSessions, data.pastSets, data.today) : [])
  const phase = !session ? 'none' : session.endedAt ? 'done' : rest ? 'rest' : 'set'

  return createPortal(
    <div className={`fit-work ${phase}`} role="dialog" aria-modal="true" aria-label="หน้าฝึก">
      <header className="fit-work-top">
        <button type="button" className="fit-work-x" onClick={onClose} aria-label="ปิดหน้าฝึก"><ChevronDown size={22} /></button>
        <div className="fit-work-title">
          <b>{session?.plan.name ?? 'หน้าฝึก'}</b>
          <span>เซ็ต {p.done}/{p.planned}</span>
        </div>
        <div className="fit-work-clock" aria-label="เวลาที่ฝึก"><small>{session?.endedAt ? 'รวม' : 'เวลา'}</small><b className="num">{session ? formatDuration(elapsedMs(session, now)) : '0:00'}</b></div>
      </header>
      <div className="fit-work-progress" aria-hidden><i style={{ transform: `scaleX(${p.planned ? p.done / p.planned : 0})` }} /></div>

      <div className="fit-work-body">
        {phase === 'none' && <div className="empty">ยังไม่ได้เริ่มฝึกวันนี้</div>}
        {phase === 'set' && target && (
          <SetStep key={`${target.exercise.id}-${target.setNo}`} exercise={target.exercise} setNo={target.setNo}
            image={liveOf(target.exercise.id)} prev={prevOf(target.exercise.id)} busy={busy}
            done={setsOf(sets, target.exercise.id)} onEdit={(n) => setEditing({ exercise: target.exercise, setNo: n })}
            onLog={(reps, w) => { void logSet(target.exercise.id, target.setNo, reps, w); if (focus === target.exercise.id && target.setNo >= target.exercise.sets) setFocus(null) }} />
        )}
        {phase === 'rest' && rest && session && (
          <RestStep untilMs={rest.untilMs} totalSec={rest.totalSec} now={now} busy={busy}
            next={targetSet(session.plan, sets, focus)}
            nextImage={(id) => liveOf(id)}
            nextWeight={(ex, n) => defaultWeight(ex, n, sets, prevOf(ex.id))}
            switching={(() => { const n = targetSet(session.plan, sets, focus); return !!n && n.exercise.id !== rest.set.exerciseId })()}
            onShift={(s) => void shiftRest(s)} onSkip={() => void skipRest()} />
        )}
        {phase === 'done' && session && <DoneStep />}
      </div>

      {(phase === 'set' || phase === 'rest') && (
        <footer className="fit-work-foot">
          <button type="button" className="fit-tool" onClick={() => setChoosing(true)}><ListOrdered size={15} />เลือกท่าอื่น</button>
          <button type="button" className="fit-tool" aria-pressed={tick} onClick={() => { setTickOn(!tick); setTick(!tick) }}>{tick ? <Volume2 size={15} /> : <VolumeX size={15} />}เสียงนับวินาที</button>
          <span style={{ flex: 1 }} />
          <ConfirmButton label="จบวันนี้" confirmLabel="แตะอีกครั้งเพื่อจบ" disabled={busy || !sets.length} onConfirm={() => void finish()} />
        </footer>
      )}
      {phase === 'done' && <footer className="fit-work-foot"><button type="button" className="btn primary fit-holo" onClick={onClose}>กลับหน้าวันนี้</button></footer>}

      {sweep && <div className="fit-sweep" aria-hidden />}
      {editing && (() => {
        const existing = sets.find((s) => s.exerciseId === editing.exercise.id && s.setNo === editing.setNo) ?? null
        if (!existing) return null
        return (
          <SetSheet exercise={editing.exercise} setNo={editing.setNo} existing={existing} initialWeight={existing.weightG}
            weights={data?.settings.weightsG ?? []} previous={prevOf(editing.exercise.id).find((s) => s.setNo === editing.setNo) ?? null}
            onClose={() => setEditing(null)}
            onSave={(reps, w) => { setEditing(null); void logSet(editing.exercise.id, editing.setNo, reps, w) }}
            onDelete={() => { setEditing(null); void deleteSet(existing.id) }} />
        )
      })()}
      {choosing && session && (
        <Sheet title="เลือกท่าที่จะทำต่อ" onClose={() => setChoosing(false)}>
          {session.plan.exercises.map((e) => {
            const done = setsOf(sets, e.id).filter((s) => s.setNo <= e.sets).length
            const full = done >= e.sets
            return (
              <button key={e.id} type="button" className="fit-pick-row" disabled={full} onClick={() => { setFocus(e.id); setChoosing(false) }}>
                <ExerciseImage startPath={liveOf(e.id)?.imageStartPath ?? null} endPath={null} label={e.name} size={44} />
                <span><b><ExName name={e.name} /></b><small>{done}/{e.sets} เซ็ต</small></span>
                {full && <Check size={18} aria-label="ครบแล้ว" />}
              </button>
            )
          })}
        </Sheet>
      )}
    </div>,
    document.body,
  )
}

function SetStep({ exercise, setNo, image, prev, busy, done, onEdit, onLog }: {
  exercise: PlannedExercise; setNo: number; image: { imageStartPath: string | null; imageEndPath: string | null } | null
  prev: ReturnType<typeof previousFor>; busy: boolean; done: FitSet[]; onEdit: (setNo: number) => void; onLog: (reps: number, weightG: Grams | null) => void
}) {
  const { data } = useFit()
  const sets = data?.sets ?? []
  const initial = useMemo(() => {
    const w = defaultWeight(exercise, setNo, sets, prev)
    return w === null && exercise.weightG === null && !prev.length ? undefined : w
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exercise.id, setNo])
  const [weight, setWeight] = useState<Grams | null | undefined>(initial)
  const options = [...new Set([...(data?.settings.weightsG ?? []), ...(weight ? [weight] : [])])].sort((a, b) => a - b)
  const ready = weight !== undefined
  const prevSame = prev.find((s) => s.setNo === setNo)
  return (
    <div className="fit-step-set">
      <div className="fit-stage"><ExerciseImage startPath={image?.imageStartPath ?? null} endPath={image?.imageEndPath ?? null} label={exercise.name} size={240} /></div>
      <h2 className="fit-work-name" aria-label={exercise.name}><ExName name={exercise.name} /></h2>
      <p className="fit-work-meta"><b>เซ็ต {setNo}</b> / {exercise.sets} · เป้า {targetLabel(exercise)}</p>
      {prevSame && <p className="fit-prev-line">ครั้งก่อน เซ็ตนี้ <b className="num">{prevSame.weightG === null ? 'ไม่ใช้ดัมเบล' : `${formatKg(prevSame.weightG)} กก.`} × {prevSame.reps}</b></p>}
      <div className="fit-label">น้ำหนัก (กก.)</div>
      <div className="fit-chips grid" role="group" aria-label="เลือกน้ำหนัก">
        {options.map((g) => <button key={g} type="button" className="fit-chip num" aria-label={`${formatKg(g)} กิโลกรัม`} aria-pressed={weight === g} onClick={() => setWeight(g)}>{formatKg(g)}</button>)}
        <button type="button" className="fit-chip wide" aria-pressed={weight === null} onClick={() => setWeight(null)}>ไม่ใช้ดัมเบล</button>
      </div>
      {!ready && <p className="fit-hint-strong">เลือกน้ำหนักก่อน แล้วแตะจำนวนครั้ง</p>}
      <div className="fit-label">ทำได้กี่ครั้ง{exercise.perSide ? ' (ต่อข้าง)' : ''} — แตะแล้วเริ่มพักเลย</div>
      <div className="fit-reps" role="group" aria-label="จำนวนครั้ง">
        {repChoices(exercise).map((r) => (
          <button key={r} type="button" className={`fit-rep num${r >= exercise.repsMin && r <= exercise.repsMax ? ' target' : ''}`} aria-label={`${r} ครั้ง`} disabled={!ready || busy} onClick={() => onLog(r, weight ?? null)}>{r}</button>
        ))}
      </div>
      {done.length > 0 && (
        <div className="fit-done-sets">
          <small>ทำแล้ว (แตะเพื่อแก้)</small>
          {done.map((s) => (
            <button key={s.id} type="button" className="fit-done-chip num" aria-label={`แก้เซ็ต ${s.setNo}: ${s.weightG === null ? '' : `${formatKg(s.weightG)} กก. `}${s.reps} ครั้ง`} onClick={() => onEdit(s.setNo)}>
              {s.setNo}. {s.weightG === null ? 'BW' : formatKg(s.weightG)}×{s.reps}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

function RestStep({ untilMs, totalSec, now, busy, next, nextImage, nextWeight, switching, onShift, onSkip }: {
  untilMs: number; totalSec: number; now: number; busy: boolean
  next: { exercise: PlannedExercise; setNo: number } | null
  nextImage: (id: string) => { imageStartPath: string | null; imageEndPath: string | null } | null
  nextWeight: (ex: PlannedExercise, setNo: number) => Grams | null
  switching: boolean; onShift: (sec: number) => void; onSkip: () => void
}) {
  const left = Math.max(0, (untilMs - now) / 1000)
  const R = 52
  const C = 2 * Math.PI * R
  const ratio = Math.max(0, Math.min(1, left / totalSec))
  const w = next ? nextWeight(next.exercise, next.setNo) : null
  const img = next ? nextImage(next.exercise.id) : null
  return (
    <div className="fit-step-rest">
      <p className="fit-rest-kind">{!next ? 'พักสุดท้าย · หมดเวลา = จบการฝึก' : switching ? 'พักเปลี่ยนท่า' : 'พักระหว่างเซ็ต'}</p>
      <div className={`fit-timer-ring${left <= 3 ? ' urgent' : ''}`} role="timer" aria-label={`พักเหลือ ${Math.ceil(left)} วินาที`}>
        <svg viewBox="0 0 120 120" aria-hidden>
          <defs><linearGradient id="fit-work-grad" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#ecd29b" /><stop offset=".55" stopColor="#c79b4c" /><stop offset="1" stopColor="#2a98a6" /></linearGradient></defs>
          <circle cx="60" cy="60" r={R} fill="none" stroke="#25272b" strokeWidth="7" />
          <circle cx="60" cy="60" r={R} fill="none" stroke="url(#fit-work-grad)" strokeWidth="7" strokeLinecap="round" strokeDasharray={C} strokeDashoffset={C * (1 - ratio)} transform="rotate(-90 60 60)" />
        </svg>
        <div className="fit-timer-center"><div><div className="big num">{formatClock(left)}</div><small>REST</small></div></div>
      </div>
      {next ? (
        <div className="fit-next-card">
          <ExerciseImage startPath={img?.imageStartPath ?? null} endPath={img?.imageEndPath ?? null} label={next.exercise.name} size={64} />
          <div><small>{switching ? 'ท่าต่อไป · เตรียมดัมเบล' : 'เซ็ตต่อไป'}</small><b><ExName name={next.exercise.name} /></b><span className="num">เซ็ต {next.setNo}/{next.exercise.sets}{w !== null ? ` · ${formatKg(w)} กก.` : ''} · {targetLabel(next.exercise)}</span></div>
        </div>
      ) : <p className="fit-rest-last">เซ็ตสุดท้ายของวันนี้แล้ว พักหมดเวลา = จบการฝึก</p>}
      <div className="fit-timer-btns">
        <button type="button" disabled={busy} onClick={() => onShift(-15)}>− 15 วิ</button>
        <button type="button" disabled={busy} onClick={() => onShift(30)}>+ 30 วิ</button>
        <button type="button" className="skip" disabled={busy} onClick={onSkip}>{next ? 'พร้อมแล้ว · ข้ามพัก' : 'ข้ามพัก · จบการฝึก'}</button>
      </div>
    </div>
  )
}

function DoneStep() {
  const { data, now } = useFit()
  const session = data?.session
  if (!session) return null
  const p = progress(session.plan, data.sets)
  return (
    <div className="fit-step-done">
      <span className="fit-done-badge"><Check size={40} strokeWidth={2.2} /></span>
      <h2>{p.done >= p.planned ? 'ครบตามแผน เก่งมาก!' : 'จบการฝึกวันนี้แล้ว'}</h2>
      <div className="fit-done-stats">
        <div><small>ใช้เวลา</small><b className="num">{formatDuration(elapsedMs(session, now))}</b></div>
        <div><small>เซ็ต</small><b className="num">{p.done}/{p.planned}</b></div>
      </div>
      <div className="fit-done-list">
        {session.plan.exercises.map((e) => {
          const list = setsOf(data.sets, e.id)
          return <div key={e.id}><b><ExName name={e.name} /></b><span className="num">{list.length ? list.map((s) => `${s.weightG === null ? 'BW' : formatKg(s.weightG)}×${s.reps}`).join(' · ') : '—'}</span></div>
        })}
      </div>
    </div>
  )
}

