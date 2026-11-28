import { useState } from 'react'
import { Minus, Plus } from 'lucide-react'
import { adjustMoney, formatBaht, parseMoneyInput } from '../../domain/money'
import { blurOnEnter, moneyInputProps } from '../inputs'

/** ช่องปรับยอด: พิมพ์จำนวนที่เพิ่ม/ลด แล้วกด + หรือ − → ยอดเดิมบวก/ลบให้ (แสดงที่มาของยอดใหม่ให้เช็กได้) */
export function AmountAdjust({ value, onChange, disabled }: { value: string; onChange: (next: string) => void; disabled?: boolean }) {
  const [delta, setDelta] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [last, setLast] = useState<string | null>(null)
  const ready = delta.trim() !== '' && parseMoneyInput(value, { allowZero: true }).ok
  const apply = (sign: 1 | -1) => {
    const before = parseMoneyInput(value, { allowZero: true })
    const r = adjustMoney(value, delta, sign)
    if (!r.ok || !before.ok) { setError(r.ok ? 'ยอดเดิมไม่ถูกต้อง' : r.error); return }
    const d = r.value - before.value
    setLast(`${formatBaht(before.value)} ${sign > 0 ? '+' : '−'} ${formatBaht(Math.abs(d))} = ${formatBaht(r.value)}`)
    setError(null)
    setDelta('')
    onChange(formatBaht(r.value))
  }
  return (
    <div className="amount-adjust">
      <div className="amount-adjust-row">
        <button type="button" className="adj-btn" aria-label="ลบออกจากยอดเดิม" disabled={disabled || !ready} onClick={() => apply(-1)}><Minus size={20} /></button>
        <input
          className={`input num ${error ? 'err' : ''}`}
          {...moneyInputProps}
          aria-label="จำนวนที่เพิ่มหรือลด"
          placeholder="เพิ่ม/ลด กี่บาท"
          value={delta}
          disabled={disabled}
          onKeyDown={blurOnEnter}
          onChange={(e) => { setDelta(e.target.value); setError(null) }}
        />
        <button type="button" className="adj-btn" aria-label="บวกเพิ่มจากยอดเดิม" disabled={disabled || !ready} onClick={() => apply(1)}><Plus size={20} /></button>
      </div>
      {error ? <div className="err-text" role="alert">{error}</div> : last && <div className="adj-note num" role="status">{last}</div>}
    </div>
  )
}
