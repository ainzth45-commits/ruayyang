import { useState } from 'react'
import { Check, Minus, Plus } from 'lucide-react'
import { Sheet } from '../../ui/components/Sheet'
import { defaultWeight, formatKg, targetLabel } from '../logic'
import type { FitSet, Grams, PlannedExercise } from '../types'
import type { QuickRow } from './FitContext'
import { ExName } from './parts'

/** weightG: undefined = ยังไม่รู้น้ำหนัก ต้องเลือกก่อน · null = ไม่ใช้ดัมเบล (เลือกเองหรือครั้งก่อนเล่นแบบนั้น) */
interface Row { on: boolean; reps: number; weightG: Grams | null | undefined }

const BW = 'bw'
const UNSET = ''

/**
 * ค่าตั้งต้นของแต่ละเซ็ต: ที่บันทึกไว้แล้ว → ครั้งก่อน → ตามแผน (เล่นทั้งท่า = ติ๊กทุกเซ็ตไว้ให้)
 * ไม่รู้น้ำหนักเลย (แผนไม่ได้ตั้ง + ไม่มีประวัติ) = ยังไม่เลือก — ห้ามเดาเป็น "ไม่ใช้ดัมเบล"
 */
export function initialRows(exercise: PlannedExercise, existing: FitSet[], previous: FitSet[]): Row[] {
  const has = existing.length > 0
  return Array.from({ length: exercise.sets }, (_, i) => {
    const n = i + 1
    const old = existing.find((s) => s.setNo === n)
    if (old) return { on: true, reps: old.reps, weightG: old.weightG }
    const prev = previous.find((s) => s.setNo === n)
    const known = defaultWeight(exercise, n, existing, previous)
    const weightG = known !== null ? known : prev && prev.weightG === null ? null : undefined
    return { on: !has, reps: prev?.reps ?? exercise.repsMin, weightG }
  })
}

/**
 * บันทึกท่าที่เล่นเองระหว่างวัน (ไม่กดเริ่มฝึก ไม่จับเวลา)
 * ติ๊กเซ็ตที่เล่นแล้ว · ปรับน้ำหนัก/จำนวนครั้งได้ · เอาติ๊กออกแล้วบันทึก = ลบเซ็ตนั้น
 */
export function QuickLogSheet({ exercise, existing, previous, weights, busy, onSave, onClose }: {
  exercise: PlannedExercise
  existing: FitSet[]
  previous: FitSet[]
  weights: Grams[]
  busy: boolean
  onSave: (rows: QuickRow[]) => void
  onClose: () => void
}) {
  const [rows, setRows] = useState<Row[]>(() => initialRows(exercise, existing, previous))
  const options = [...new Set([...weights, ...rows.map((r) => r.weightG).filter((g): g is Grams => typeof g === 'number')])].sort((a, b) => a - b)
  const picked = rows.filter((r) => r.on).length
  const needWeight = rows.some((r) => r.on && r.weightG === undefined)
  const patch = (i: number, p: Partial<Row>) => setRows((list) => list.map((r, j) => (j === i ? { ...r, ...p } : r)))
  // เลือกน้ำหนักเซ็ตหนึ่ง → เซ็ตถัดไปที่ยังไม่ได้เลือกใช้ค่าเดียวกัน (ดัมเบลคู่เดิม ไม่ต้องเลือกซ้ำทุกเซ็ต)
  const pickWeight = (i: number, weightG: Grams | null) =>
    setRows((list) => list.map((r, j) => (j === i || (j > i && r.weightG === undefined) ? { ...r, weightG } : r)))
  const save = () => onSave(rows.flatMap((r, i) => (r.on && r.weightG !== undefined ? [{ setNo: i + 1, reps: r.reps, weightG: r.weightG }] : [])))
  const label = picked === 0 ? (existing.length ? 'ลบที่บันทึกไว้' : 'เลือกเซ็ตที่เล่นก่อน') : needWeight ? 'เลือกน้ำหนักก่อน' : `บันทึก ${picked} เซ็ต`

  return (
    <Sheet title={<><ExName name={exercise.name} /><small className="fit-sheet-sub">บันทึกว่าเล่นแล้ว · เป้า {exercise.sets} เซ็ต × {targetLabel(exercise)}</small></>} onClose={onClose}>
      <p className="fit-quick-hint">ไม่จับเวลา · บันทึกครบทุกท่าแล้วจุดแดงหาย</p>
      <div className="fit-quick-rows" role="list" aria-label="เซ็ตที่เล่นแล้ว">
        {rows.map((r, i) => (
          <div key={i} role="listitem" className={`fit-quick-row${r.on ? '' : ' off'}`}>
            <button type="button" className="fit-quick-set" aria-pressed={r.on} aria-label={`เซ็ต ${i + 1} เล่นแล้ว`} onClick={() => patch(i, { on: !r.on })}>
              <span className="fit-quick-check" aria-hidden>{r.on && <Check size={15} strokeWidth={3} />}</span>เซ็ต {i + 1}
            </button>
            <select className={`fit-quick-weight num${r.weightG === undefined ? ' unset' : ''}`} aria-label={`น้ำหนักเซ็ต ${i + 1}`} disabled={!r.on}
              value={r.weightG === undefined ? UNSET : r.weightG === null ? BW : String(r.weightG)}
              onChange={(e) => e.target.value !== UNSET && pickWeight(i, e.target.value === BW ? null : Number(e.target.value))}>
              {r.weightG === undefined && <option value={UNSET} disabled>เลือกน้ำหนัก</option>}
              {options.map((g) => <option key={g} value={g}>{formatKg(g)} กก.</option>)}
              <option value={BW}>ไม่ใช้ดัมเบล</option>
            </select>
            <span className="fit-quick-reps" role="group" aria-label={`จำนวนครั้งเซ็ต ${i + 1}`}>
              <button type="button" aria-label="ลดจำนวนครั้ง" disabled={!r.on || r.reps <= 1} onClick={() => patch(i, { reps: r.reps - 1 })}><Minus size={16} /></button>
              <b className="num" aria-live="polite">{r.reps}</b>
              <button type="button" aria-label="เพิ่มจำนวนครั้ง" disabled={!r.on || r.reps >= 200} onClick={() => patch(i, { reps: r.reps + 1 })}><Plus size={16} /></button>
            </span>
          </div>
        ))}
      </div>
      {exercise.perSide && <p className="fit-quick-note">จำนวนครั้งนับต่อข้าง</p>}
      <button type="button" className="btn primary fit-holo" disabled={busy || needWeight || (picked === 0 && !existing.length)} onClick={save}>{label}</button>
    </Sheet>
  )
}
