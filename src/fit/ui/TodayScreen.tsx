import { useState } from 'react'
import { Check, ExternalLink, NotebookPen, Play, Repeat2, Square } from 'lucide-react'
import { dateLabel } from '../../domain/month'
import { PageHeader } from '../../ui/components/PageHeader'
import { ConfirmButton, Sheet } from '../../ui/components/Sheet'
import { activeRest, defaultWeight, elapsedMs, formatClock, formatDuration, formatKg, nextSet, previousFor, progress, repsLabel, setsOf, targetLabel, weekdayOf } from '../logic'
import type { FitExercise, FitSet, PlannedExercise } from '../types'
import { useFit } from './FitContext'
import { EmptyPlan, ExerciseImage } from './parts'
import { SetSheet } from './SetSheet'

const DAY_NAMES = ['', 'วันจันทร์', 'วันอังคาร', 'วันพุธ', 'วันพฤหัสบดี', 'วันศุกร์', 'วันเสาร์', 'วันอาทิตย์']

export function TodayScreen({ onOpenPlan }: { onOpenPlan: () => void }) {
  const { data, now, busy, start, cancel, logSet, deleteSet, finish } = useFit()
  const [picking, setPicking] = useState(false)
  const [editing, setEditing] = useState<{ exercise: PlannedExercise; setNo: number } | null>(null)
  const [noteFor, setNoteFor] = useState<FitExercise | null>(null)
  if (!data) return <div className="page"><div className="loading"><div className="spinner" /></div></div>

  const { today, templates, exercises, schedule, session, sets, pastSessions, pastSets, settings } = data
  const scheduledId = schedule[weekdayOf(today)]
  const scheduled = templates.find((t) => t.id === scheduledId) ?? null
  const sub = `${DAY_NAMES[weekdayOf(today)]} · ${dateLabel(today)}`
  const header = (title: string) => <PageHeader eyebrow="01 — Today" title={title} sub={sub} />

  if (!templates.length) return <div className="page">{header('เริ่มวางแผนฝึก')}<EmptyPlan onOpenPlan={onOpenPlan} /></div>

  const live = (id: string) => exercises.find((e) => e.id === id) ?? null
  const prevOf = (id: string) => previousFor(id, pastSessions, pastSets, today)
  const picker = picking && (
    <Sheet title="เลือกชุดที่จะเล่นวันนี้" onClose={() => setPicking(false)}>
      <p className="muted" style={{ marginTop: 0, fontSize: 13.5 }}>ตารางสัปดาห์ไม่เลื่อน · ประวัติจะบันทึกว่าเล่นชุดอื่นแทน</p>
      {templates.map((t) => (
        <button key={t.id} type="button" className="btn ghost" disabled={busy} onClick={() => { setPicking(false); void start(t.id) }}>
          {t.name}{t.id === scheduledId ? ' (ตามแผน)' : ''} · {exercises.filter((e) => e.templateId === t.id).length} ท่า
        </button>
      ))}
    </Sheet>
  )

  // ---------- ยังไม่เริ่มฝึก ----------
  if (!session) {
    const list = scheduled ? exercises.filter((e) => e.templateId === scheduled.id) : []
    return (
      <div className="page">
        {header(scheduled ? scheduled.name : 'วันพัก')}
        {scheduled ? (
          <>
            <div className="fit-plan-list">
              {list.map((e) => {
                const prev = prevOf(e.id)
                return (
                  <div key={e.id} className="fit-ex">
                    <div className="fit-ex-top">
                      <ExerciseImage startPath={e.imageStartPath} endPath={e.imageEndPath} label={e.name} size={56} />
                      <div className="fit-ex-name"><b>{e.name}</b><span>{e.sets} เซ็ต × {repsLabel(e)} · พัก {formatClock(e.restSec)}</span>
                        {prev.length > 0 && <span className="fit-prev">ครั้งก่อน {prevLine(prev)}</span>}</div>
                    </div>
                  </div>
                )
              })}
              {!list.length && <div className="empty">ชุดนี้ยังไม่มีท่า — เพิ่มในหน้าแผน</div>}
            </div>
            <div className="fit-actions">
              <button type="button" className="btn primary fit-holo" disabled={busy || !list.length} onClick={() => void start(scheduled.id)}><Play size={18} />เริ่มฝึก</button>
              <button type="button" className="btn ghost" disabled={busy} onClick={() => setPicking(true)}><Repeat2 size={18} />เล่นชุดอื่นแทน</button>
            </div>
          </>
        ) : (
          <>
            <div className="notice fit-rest-day">วันนี้เป็นวันพักตามแผน พักให้เต็มที่ กล้ามโตตอนพักนะ</div>
            <div className="fit-actions"><button type="button" className="btn ghost" disabled={busy} onClick={() => setPicking(true)}><Repeat2 size={18} />ฝึกชดเชย (เลือกชุด)</button></div>
          </>
        )}
        {picker}
      </div>
    )
  }

  // ---------- กำลังฝึก / ฝึกเสร็จแล้ว ----------
  const p = progress(session.plan, sets)
  const next = session.endedAt ? null : nextSet(session.plan, sets)
  const rest = activeRest(session, sets, now)
  const swapped = session.templateId !== scheduledId
  return (
    <div className="page">
      {header(session.plan.name)}
      <div className={`fit-stat${session.endedAt ? ' done' : ''}`} role="status">
        <div><small>{session.endedAt ? 'ใช้เวลาฝึก' : 'เล่นไป'}</small><b className="num">{formatDuration(elapsedMs(session, now))}</b></div>
        <div><small>เซ็ต</small><b className="num">{p.done}/{p.planned}</b></div>
        <div className="fit-stat-tag">{session.endedAt ? (p.done >= p.planned ? 'ครบตามแผน' : 'ทำบางส่วน') : rest ? `พัก ${formatClock((rest.untilMs - now) / 1000)}` : 'ลุยเลย'}{swapped && <em>เล่นแทน/ชดเชย</em>}</div>
      </div>

      {session.plan.exercises.map((ex) => {
        const mine = setsOf(sets, ex.id)
        const prev = prevOf(ex.id)
        const info = live(ex.id)
        const complete = mine.filter((s) => s.setNo <= ex.sets).length >= ex.sets
        return (
          <section key={ex.id} className={`fit-ex${complete ? ' complete' : ''}${next?.exercise.id === ex.id ? ' now' : ''}`}>
            <div className="fit-ex-top">
              <ExerciseImage startPath={info?.imageStartPath ?? null} endPath={info?.imageEndPath ?? null} label={ex.name} size={56} />
              <div className="fit-ex-name"><b>{ex.name}</b><span>เป้า {targetLabel(ex)} · พัก {formatClock(ex.restSec)}</span></div>
              {complete && <Check className="fit-ex-check" size={20} aria-label="ครบแล้ว" />}
            </div>
            <div className="fit-sets" role="group" aria-label={`เซ็ตของ ${ex.name}`}>
              {Array.from({ length: Math.max(ex.sets, ...mine.map((s) => s.setNo)) }, (_, i) => i + 1).map((n) => {
                const s = mine.find((x) => x.setNo === n)
                const isNext = next?.exercise.id === ex.id && next.setNo === n
                const cls = s ? (s.reps < ex.repsMin ? 'short' : 'ok') : isNext ? 'next' : ''
                return (
                  <button key={n} type="button" className={`fit-set ${cls}`} disabled={busy || (!s && !!session.endedAt)}
                    aria-label={s ? `เซ็ต ${n}: ${s.weightG === null ? '' : `${formatKg(s.weightG)} กก. `}${s.reps} ครั้ง แตะเพื่อแก้` : `บันทึกเซ็ต ${n}`}
                    onClick={() => setEditing({ exercise: ex, setNo: n })}>
                    {s ? <><span className="w num">{s.weightG === null ? 'BW' : formatKg(s.weightG)}</span><span className="r">× {s.reps}</span></>
                      : <><span className="w num">{n}</span><span className="r">เซ็ต</span></>}
                  </button>
                )
              })}
            </div>
            {prev.length > 0 && <p className="fit-prev">ครั้งก่อน {prevLine(prev)}</p>}
            {(info?.note || info?.videoUrl || info) && (
              <div className="fit-ex-tools">
                {info?.note && <p className="fit-note"><NotebookPen size={13} aria-hidden />{info.note}</p>}
                <div>
                  {info?.videoUrl && <a className="fit-tool" href={info.videoUrl} target="_blank" rel="noopener noreferrer"><ExternalLink size={14} />ดูท่า</a>}
                  {info && <button type="button" className="fit-tool" onClick={() => setNoteFor(info)}><NotebookPen size={14} />{info.note ? 'แก้โน้ต' : 'โน้ต'}</button>}
                </div>
              </div>
            )}
          </section>
        )
      })}

      <div className="fit-actions">
        {!session.endedAt && sets.length > 0 && (
          <ConfirmButton label={next ? 'จบวันนี้ (ทำบางส่วน)' : 'จบวันนี้'} confirmLabel="แตะอีกครั้งเพื่อจบการฝึก" disabled={busy} onConfirm={() => void finish()} />
        )}
        {!session.endedAt && sets.length === 0 && (
          <ConfirmButton label="ยกเลิกการฝึกวันนี้" confirmLabel="แตะอีกครั้งเพื่อยกเลิก" disabled={busy} onConfirm={() => void cancel()} />
        )}
        {session.endedAt && <p className="muted fit-done-note"><Square size={12} /> จบการฝึกแล้ว · แตะเซ็ตเพื่อแก้ตัวเลขได้</p>}
      </div>

      {editing && (() => {
        const existing = sets.find((s) => s.exerciseId === editing.exercise.id && s.setNo === editing.setNo) ?? null
        const prev = prevOf(editing.exercise.id)
        const w = defaultWeight(editing.exercise, editing.setNo, sets, prev)
        return (
          <SetSheet
            exercise={editing.exercise}
            setNo={editing.setNo}
            existing={existing}
            initialWeight={w === null && editing.exercise.weightG === null && !prev.length ? undefined : w}
            weights={settings.weightsG}
            previous={prev.find((s) => s.setNo === editing.setNo) ?? null}
            onClose={() => setEditing(null)}
            onSave={(reps, weightG) => { setEditing(null); void logSet(editing.exercise.id, editing.setNo, reps, weightG) }}
            onDelete={existing ? () => { setEditing(null); void deleteSet(existing.id) } : undefined}
          />
        )
      })()}
      {noteFor && <NoteSheet exercise={noteFor} onClose={() => setNoteFor(null)} />}
    </div>
  )
}

function prevLine(prev: FitSet[]): string {
  return prev.map((s) => `${s.weightG === null ? 'BW' : formatKg(s.weightG)}×${s.reps}`).join(' · ')
}

/** โน้ตรายท่า — เก็บที่ตัวท่า ครั้งหน้าเปิดท่าเดิมเห็นโน้ตเดิม */
function NoteSheet({ exercise, onClose }: { exercise: FitExercise; onClose: () => void }) {
  const { repo, act, busy } = useFit()
  const [text, setText] = useState(exercise.note ?? '')
  const save = async () => {
    const note = text.replace(/[​-‍﻿]/g, '').trim().slice(0, 300) || null
    const { id, ...rest } = exercise
    const ok = await act(() => repo.saveExercise({ ...rest, id, note }), 'บันทึกโน้ตแล้ว')
    if (ok) onClose()
  }
  return (
    <Sheet title={`โน้ต · ${exercise.name}`} onClose={onClose}>
      <label className="field"><span>เช่น ไหล่ซ้ายตึง · ศอกกางเกิน · ลองช้าลงตอนลง</span>
        <textarea className="input fit-textarea" maxLength={300} value={text} onChange={(e) => setText(e.target.value)} />
      </label>
      <button type="button" className="btn primary" disabled={busy} onClick={() => void save()}>บันทึกโน้ต</button>
    </Sheet>
  )
}
