import { useState } from 'react'
import { ConfirmButton, Sheet } from '../../ui/components/Sheet'
import { formatKg, repChoices, targetLabel } from '../logic'
import type { FitSet, Grams, PlannedExercise } from '../types'
import { splitName } from '../logic'

/**
 * แผงบันทึกเซ็ต: น้ำหนักเลือกไว้ให้แล้ว → แตะจำนวนครั้ง = บันทึกทันที (แตะเดียวจบ)
 * เปลี่ยนดัมเบล = แตะน้ำหนักก่อน แล้วแตะจำนวนครั้ง
 */
export function SetSheet({ exercise, setNo, existing, initialWeight, weights, previous, onSave, onDelete, onClose }: {
  exercise: PlannedExercise
  setNo: number
  existing: FitSet | null
  /** undefined = ยังไม่รู้น้ำหนัก ต้องเลือกก่อน */
  initialWeight: Grams | null | undefined
  weights: Grams[]
  previous: FitSet | null
  onSave: (reps: number, weightG: Grams | null) => void
  onDelete?: () => void
  onClose: () => void
}) {
  const [weight, setWeight] = useState<Grams | null | undefined>(existing ? existing.weightG : initialWeight)
  const [other, setOther] = useState('')
  const options = [...new Set([...weights, ...(weight ? [weight] : [])])].sort((a, b) => a - b)
  const choices = repChoices(exercise)
  const ready = weight !== undefined
  const otherReps = /^\d{1,3}$/.test(other.trim()) ? Number(other.trim()) : null
  const save = (reps: number) => { if (ready) onSave(reps, weight ?? null) }

  return (
    <Sheet title={<>{splitName(exercise.name).main}<small className="fit-sheet-sub">เซ็ต {setNo}/{exercise.sets} · เป้า {targetLabel(exercise)}</small></>} onClose={onClose}>
      {previous && <p className="fit-prev-line">ครั้งก่อน เซ็ตนี้ <b className="num">{previous.weightG === null ? '—' : `${formatKg(previous.weightG)} กก.`} × {previous.reps}</b></p>}

      <div className="fit-label">น้ำหนัก (กก.)</div>
      <div className="fit-chips grid" role="group" aria-label="เลือกน้ำหนัก">
        {options.map((g) => (
          <button key={g} type="button" className="fit-chip num" aria-label={`${formatKg(g)} กิโลกรัม`} aria-pressed={weight === g} onClick={() => setWeight(g)}>{formatKg(g)}</button>
        ))}
        <button type="button" className="fit-chip wide" aria-pressed={weight === null} onClick={() => setWeight(null)}>ไม่ใช้ดัมเบล</button>
      </div>
      {!ready && <p className="fit-hint-strong">เลือกน้ำหนักก่อน แล้วแตะจำนวนครั้ง</p>}

      <div className="fit-label">ทำได้กี่ครั้ง{exercise.perSide ? ' (ต่อข้าง)' : ''}</div>
      <div className="fit-reps" role="group" aria-label="จำนวนครั้ง">
        {choices.map((r) => (
          <button key={r} type="button" className={`fit-rep num${r >= exercise.repsMin && r <= exercise.repsMax ? ' target' : ''}`} aria-label={`${r} ครั้ง`} aria-pressed={existing?.reps === r} disabled={!ready} onClick={() => save(r)}>{r}</button>
        ))}
      </div>
      <div className="fit-other">
        <input className="input num" inputMode="numeric" placeholder="จำนวนอื่น" aria-label="จำนวนครั้งอื่น" value={other} maxLength={3} onChange={(e) => setOther(e.target.value.replace(/\D/g, ''))} />
        <button type="button" className="btn ghost" disabled={!ready || otherReps === null || otherReps > 200} onClick={() => otherReps !== null && save(otherReps)}>บันทึก</button>
      </div>
      {existing && onDelete && <div style={{ marginTop: 14 }}><ConfirmButton label="ลบเซ็ตนี้" confirmLabel="แตะอีกครั้งเพื่อลบ" onConfirm={onDelete} /></div>}
    </Sheet>
  )
}
