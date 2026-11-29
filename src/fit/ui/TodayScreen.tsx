import { useState } from 'react'
import { CheckCheck, CircleCheck, NotebookPen, Repeat2 } from 'lucide-react'
import { addDays, dateLabel } from '../../domain/month'
import { PageHeader } from '../../ui/components/PageHeader'
import { Sheet } from '../../ui/components/Sheet'
import { estimateMinutes, formatClock, formatKg, previousFor, progress, setsOf, snapshotPlan, targetLabel, weekdayOf, weekStart } from '../logic'
import type { FitExercise, FitSet, PlannedExercise } from '../types'
import { useFit } from './FitContext'
import { EmptyPlan, ExerciseImage, ExName, TemplatePicker } from './parts'
import { QuickLogSheet } from './QuickLogSheet'

const DAY_NAMES = ['', 'วันจันทร์', 'วันอังคาร', 'วันพุธ', 'วันพฤหัสบดี', 'วันศุกร์', 'วันเสาร์', 'วันอาทิตย์']
const SHORT = ['', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส', 'อา']

/**
 * หน้า "วันนี้" = ดูโปรแกรมของวันนี้ (มีรูปประกอบ) — การฝึกแบบจับเวลา (เริ่ม · พัก · เวลา) อยู่ในหน้าฝึก = ปุ่มกลางด้านล่าง
 * ข้อยกเว้นเดียว (เจ้านายสั่ง 29 พ.ย.): ท่าที่เล่นเองระหว่างวัน กด "บันทึกว่าเล่นแล้ว" ได้ที่การ์ดท่า โดยไม่ต้องกดเริ่มฝึก
 */
export function TodayScreen({ onOpenPlan }: { onOpenPlan: () => void }) {
  const { data, busy, todayPick, pickToday, quickLog } = useFit()
  const [picking, setPicking] = useState(false)
  const [noteFor, setNoteFor] = useState<FitExercise | null>(null)
  const [logFor, setLogFor] = useState<PlannedExercise | null>(null)
  if (!data) return <div className="page"><div className="loading"><div className="spinner" /></div></div>

  const { today, templates, exercises, schedule, session, sets, pastSessions, pastSets, settings } = data
  const scheduledId = schedule[weekdayOf(today)]
  const scheduled = templates.find((t) => t.id === scheduledId) ?? null
  const sub = `${DAY_NAMES[weekdayOf(today)]} · ${dateLabel(today)}`
  if (!templates.length) return <div className="page"><PageHeader eyebrow="01 — Today" title="เริ่มวางแผนฝึก" sub={sub} /><EmptyPlan onOpenPlan={onOpenPlan} /></div>

  // โปรแกรมที่แสดง: เริ่มฝึกแล้ว = สำเนาแผนของวันนี้ · เลือกเล่นแทนไว้ = ชุดที่เลือก · ไม่งั้นตามตาราง
  const picked = todayPick ? templates.find((t) => t.id === todayPick) ?? null : null
  const shown = picked ?? scheduled
  const plan = session?.plan ?? (shown ? snapshotPlan(shown, exercises.filter((e) => e.templateId === shown.id)) : null)
  const swapped = session ? session.templateId !== scheduledId : !!picked && picked.id !== scheduledId
  const live = (id: string) => exercises.find((e) => e.id === id) ?? null
  const prevOf = (id: string) => previousFor(id, pastSessions, pastSets, today)
  const totalSets = plan?.exercises.reduce((a, e) => a + e.sets, 0) ?? 0
  // บันทึกเองได้เมื่อยังไม่ได้กดเริ่มฝึก (กดเริ่มแล้ว = บันทึกในหน้าฝึก)
  const planTemplateId = session?.templateId ?? shown?.id ?? null
  const canQuickLog = (!session || session.startedAt === null) && !!planTemplateId
  const quick = session && session.startedAt === null ? progress(session.plan, sets) : null

  return (
    <div className="page">
      <PageHeader eyebrow="01 — Today" title="โปรแกรมวันนี้" sub={sub} />
      <WeekStrip />

      <section className={`fit-hero${plan ? '' : ' rest'}`}>
        <div className="fit-hero-top">
          <div>
            <small>{swapped ? `เล่นแทน${scheduled ? ` (แผนเดิม: ${scheduled.name})` : ' · ชดเชยวันพัก'}` : 'ตามแผนวันนี้'}</small>
            <h2>{plan ? plan.name : 'วันพัก'}</h2>
          </div>
        </div>
        {plan ? (
          <div className="fit-hero-stats">
            <div><b className="num">{plan.exercises.length}</b><small>ท่า</small></div>
            <div><b className="num">{totalSets}</b><small>เซ็ต</small></div>
            <div><b className="num">~{estimateMinutes(plan.exercises, settings.transitionRestSec)}</b><small>นาที</small></div>
          </div>
        ) : <p className="fit-hero-rest">พักให้เต็มที่ กล้ามโตตอนพักนะ</p>}
        <p className="fit-hero-hint">{!plan ? 'อยากฝึกชดเชย เลือกชุดด้านล่างได้'
          : quick && quick.done >= quick.planned ? 'บันทึกเองครบทุกท่าแล้ว เก่งมาก!'
          : quick ? `บันทึกเองแล้ว ${quick.done}/${quick.planned} เซ็ต · กดเริ่มฝึกเพื่อเล่นท่าที่เหลือ`
          : 'ฝึกที่ปุ่มตรงกลางด้านล่าง · เล่นเองบางท่าแล้ว กดบันทึกที่การ์ดท่าได้'}</p>
      </section>

      {!session && (
        <div className="fit-swap-row">
          <button type="button" className="btn ghost fit-swap" disabled={busy} onClick={() => setPicking(true)}><Repeat2 size={18} />{scheduled || picked ? 'เปลี่ยนชุดของวันนี้' : 'ฝึกชดเชย (เลือกชุด)'}</button>
          {picked && <button type="button" className="fit-link-btn" onClick={() => pickToday(null)}>กลับไปใช้ตามแผน</button>}
        </div>
      )}

      {plan && (
        <>
          <div className="section-head" style={{ marginTop: 22 }}><h2>ท่าที่ต้องทำ</h2><span className="aside">{plan.exercises.length} ท่า</span></div>
          {plan.exercises.map((ex, i) => (
            <ProgramCard key={ex.id} index={i + 1} ex={ex} info={live(ex.id)} prev={prevOf(ex.id)} done={session ? setsOf(sets, ex.id) : []}
              onNote={setNoteFor} onLog={canQuickLog ? () => setLogFor(ex) : undefined} />
          ))}
          {!plan.exercises.length && <div className="empty">ชุดนี้ยังไม่มีท่า — เพิ่มในหน้าแผน</div>}
        </>
      )}

      {picking && <TemplatePicker scheduledId={scheduledId} onClose={() => setPicking(false)} onPick={(id) => { setPicking(false); pickToday(id === scheduledId ? null : id) }} />}
      {noteFor && <NoteSheet exercise={noteFor} onClose={() => setNoteFor(null)} />}
      {logFor && planTemplateId && (
        <QuickLogSheet key={logFor.id} exercise={logFor} existing={session ? setsOf(sets, logFor.id) : []} previous={prevOf(logFor.id)} weights={settings.weightsG} busy={busy}
          onClose={() => setLogFor(null)}
          onSave={(rows) => void quickLog(planTemplateId, logFor.id, rows).then((ok) => ok && setLogFor(null))} />
      )}
    </div>
  )
}

/** การ์ดท่า: รูปประกอบ · เป้า · พัก · ครั้งก่อน · ที่เล่นแล้ววันนี้ + ปุ่มบันทึกว่าเล่นแล้ว */
function ProgramCard({ index, ex, info, prev, done, onNote, onLog }: {
  index: number; ex: PlannedExercise; info: FitExercise | null; prev: FitSet[]; done: FitSet[]; onNote: (e: FitExercise) => void; onLog?: () => void
}) {
  const doneCount = new Set(done.filter((s) => s.setNo <= ex.sets).map((s) => s.setNo)).size
  const complete = doneCount >= ex.sets
  return (
    <article className={`fit-program${complete ? ' complete' : ''}`}>
      <ExerciseImage startPath={info?.imageStartPath ?? null} endPath={info?.imageEndPath ?? null} label={ex.name} size={96} />
      <div className="fit-program-body">
        <span className="fit-program-no num">{String(index).padStart(2, '0')}</span>
        <h3 className="fit-program-name" aria-label={ex.name}><ExName name={ex.name} /></h3>
        <span className="fit-program-meta"><b className="num">{ex.sets}</b> เซ็ต × {targetLabel(ex)} · พัก {formatClock(ex.restSec)}{ex.weightG !== null ? ` · ${formatKg(ex.weightG)} กก.` : ''}</span>
        {doneCount > 0 && (
          <span className={`fit-program-done${complete ? ' ok' : ''}`}>
            <CircleCheck size={13} aria-hidden />{complete ? 'เล่นครบแล้ว' : `เล่นแล้ว ${doneCount}/${ex.sets} เซ็ต`} · {done.map((s) => `${s.weightG === null ? 'BW' : formatKg(s.weightG)}×${s.reps}`).join(' · ')}
          </span>
        )}
        {prev.length > 0 && <span className="fit-prev">ครั้งก่อน {prev.map((s) => `${s.weightG === null ? 'BW' : formatKg(s.weightG)}×${s.reps}`).join(' · ')}</span>}
        {info?.note && <p className="fit-note"><NotebookPen size={13} aria-hidden />{info.note}</p>}
        {(info || onLog) && (
          <div className="fit-program-tools">
            {onLog && <button type="button" className="fit-link-btn" onClick={onLog}><CheckCheck size={14} />{doneCount ? 'แก้ที่บันทึกไว้' : 'บันทึกว่าเล่นแล้ว'}</button>}
            {info && <button type="button" className="fit-link-btn" onClick={() => onNote(info)}><NotebookPen size={13} />{info.note ? 'แก้โน้ต' : 'เพิ่มโน้ต'}</button>}
          </div>
        )}
      </div>
    </article>
  )
}

/** แถบสัปดาห์นี้ จ–อา: วันไหนเป็นชุดอะไร (ดูโปรแกรมอย่างเดียว ไม่มีสถานะการฝึก) */
function WeekStrip() {
  const { data } = useFit()
  if (!data) return null
  const { today, schedule, templates, session } = data
  const start = weekStart(today)
  return (
    <div className="fit-weekstrip" role="list" aria-label="โปรแกรมสัปดาห์นี้">
      {Array.from({ length: 7 }, (_, i) => addDays(start, i)).map((d) => {
        const name = (d === today ? session?.plan.name : undefined) ?? templates.find((t) => t.id === schedule[weekdayOf(d)])?.name ?? 'พัก'
        const rest = name === 'พัก'
        return (
          <div key={d} role="listitem" className={`fit-wday${rest ? ' off' : ''}${d === today ? ' is-today' : ''}`} aria-label={`${SHORT[weekdayOf(d)]} ${Number(d.slice(8))}: ${name}`}>
            <small>{SHORT[weekdayOf(d)]}</small>
            <b className="num">{Number(d.slice(8))}</b>
            <span>{name}</span>
          </div>
        )
      })}
    </div>
  )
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
