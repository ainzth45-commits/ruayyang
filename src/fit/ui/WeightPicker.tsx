import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronDown } from 'lucide-react'
import { formatKg } from '../logic'
import type { Grams } from '../types'

/** ค่าที่เลือกได้: กรัม · null = ไม่ใช้ดัมเบล */
type Choice = Grams | null
const PANEL_GAP = 6
const ROW_H = 44
const MARGIN = 12
/** แตะข้างนอกแล้ว click ที่ตามมาต้องมาภายในเวลานี้ (เกินนี้ = ไม่ใช่การแตะครั้งเดียวกัน) */
const SWALLOW_MS = 800

/**
 * แตะข้างนอกเพื่อปิดแผง = ปิดแค่แผง เหมือนเมนูของระบบ — กิน click ที่ตามมาครั้งเดียว
 * ไม่งั้น click ไปถึงพื้นที่มืดของแผ่น (scrim) แล้วแผ่นปิดทั้งแผ่น ที่กรอกไว้หาย (ไอริสเจอ บรีฟ #109)
 */
function swallowNextClick(): void {
  const eat = (e: MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    done()
  }
  const done = () => {
    window.removeEventListener('click', eat, true)
    window.removeEventListener('pointerdown', done, true)
    window.removeEventListener('pointercancel', done, true)
    window.clearTimeout(timer)
  }
  const timer = window.setTimeout(done, SWALLOW_MS)
  window.addEventListener('click', eat, true)
  // กินเฉพาะ click ของการแตะครั้งนี้: ลากเลื่อนแทนแตะ (pointercancel) หรือเริ่มแตะใหม่ = เลิกดัก ไม่กินแตะถัดไป
  window.addEventListener('pointercancel', done, true)
  window.addEventListener('pointerdown', done, true)
}

/**
 * ตัวเลือกน้ำหนักแทน <select> (เมนูของ <select> เป็นของระบบ แต่งไม่ได้ — เจ้านายขอให้เข้ากับแอป 29 พ.ย.)
 * แผงลอยวาดผ่าน portal เหนือแผ่น (ไม่ถูกตัดในแผ่นที่เลื่อนได้) · เปิดลง/ขึ้นตามที่ว่าง · Esc/แตะข้างนอกปิด · ลูกศรเลื่อนได้
 */
export function WeightPicker({ value, options, label, disabled, onPick }: {
  /** undefined = ยังไม่เลือก */
  value: Choice | undefined
  options: Grams[]
  /** ชื่อสำหรับโปรแกรมอ่านจอ เช่น "น้ำหนักเซ็ต 1" */
  label: string
  disabled?: boolean
  onPick: (v: Choice) => void
}) {
  const id = useId()
  const btn = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState<{ left: number; width: number; top?: number; bottom?: number; maxHeight: number } | null>(null)
  const choices: Choice[] = [...options, null]
  const [active, setActive] = useState(0)
  const text = value === undefined ? 'เลือกน้ำหนัก' : value === null ? 'ไม่ใช้ดัมเบล' : `${formatKg(value)} กก.`

  // วางแผงใต้ปุ่ม ถ้าที่ว่างด้านล่างไม่พอ (และด้านบนมากกว่า) เปิดขึ้นแทน
  useLayoutEffect(() => {
    if (!open || !btn.current) return
    const r = btn.current.getBoundingClientRect()
    const vh = window.innerHeight
    const want = choices.length * ROW_H + 16
    const below = vh - r.bottom - PANEL_GAP - MARGIN
    const above = r.top - PANEL_GAP - MARGIN
    const width = Math.max(r.width, 168)
    const left = Math.min(Math.max(MARGIN, r.left), window.innerWidth - width - MARGIN)
    if (below >= want || below >= above) setPos({ left, width, top: r.bottom + PANEL_GAP, maxHeight: Math.max(120, below) })
    else setPos({ left, width, bottom: vh - r.top + PANEL_GAP, maxHeight: Math.max(120, above) })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  useEffect(() => {
    if (!open) return
    const outside = (e: PointerEvent) => {
      const t = e.target as Node
      if (panel.current?.contains(t) || btn.current?.contains(t)) return
      swallowNextClick()
      setOpen(false)
    }
    // เลื่อน/ย่อขยายจอ ตำแหน่งแผงจะเพี้ยน → ปิดไปเลย (แตะใหม่ได้)
    const close = (e: Event) => { if (!panel.current?.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('pointerdown', outside, true)
    window.addEventListener('resize', close)
    document.addEventListener('scroll', close, true)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      window.removeEventListener('resize', close)
      document.removeEventListener('scroll', close, true)
    }
  }, [open])

  // แถวที่ไฮไลต์ (ลูกศร/ค่าที่เลือก) ต้องอยู่ในมุมมองเสมอ แม้แผงถูกจำกัดความสูงบนจอเตี้ย
  useEffect(() => {
    if (!open || !pos) return
    document.getElementById(`${id}-${active}`)?.scrollIntoView?.({ block: 'nearest' })
  }, [open, pos, active, id])

  const show = () => {
    const i = value === undefined ? 0 : choices.indexOf(value)
    setActive(i < 0 ? 0 : i)
    setPos(null)
    setOpen(true)
  }
  const pick = (v: Choice) => {
    onPick(v)
    setOpen(false)
    btn.current?.focus()
  }
  const onKey = (e: KeyboardEvent) => {
    if (!open) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); show() }
      return
    }
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setOpen(false); btn.current?.focus() } // ปิดแค่แผง ไม่ปิดแผ่น
    else if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(choices.length - 1, a + 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(0, a - 1)) }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(choices[active]) }
    else if (e.key === 'Tab') setOpen(false)
  }

  return (
    <>
      <button ref={btn} type="button" className={`fit-wpick${value === undefined ? ' unset' : ''}${open ? ' open' : ''}`} disabled={disabled}
        aria-label={`${label}: ${text}`} aria-haspopup="listbox" aria-expanded={open} aria-controls={open ? id : undefined}
        aria-activedescendant={open ? `${id}-${active}` : undefined}
        onClick={() => (open ? setOpen(false) : show())} onKeyDown={onKey}>
        <span className="num">{text}</span>
        <ChevronDown size={16} aria-hidden />
      </button>
      {open && createPortal(
        <div ref={panel} id={id} role="listbox" aria-label={label} tabIndex={-1} className={`fit-wpanel${pos?.bottom !== undefined ? ' up' : ''}`} onKeyDown={onKey}
          style={pos ? { left: pos.left, width: pos.width, top: pos.top, bottom: pos.bottom, maxHeight: pos.maxHeight } : { visibility: 'hidden' }}>
          {choices.map((c, i) => {
            const selected = c === value
            return (
              <div key={c ?? 'bw'} id={`${id}-${i}`} role="option" aria-selected={selected} aria-label={c === null ? 'ไม่ใช้ดัมเบล' : `${formatKg(c)} กก.`} className={`fit-wopt${c === null ? ' bw' : ''}${i === active ? ' active' : ''}`}
                onPointerEnter={() => setActive(i)} onClick={() => pick(c)}>
                <span className="num">{c === null ? 'ไม่ใช้ดัมเบล' : <>{formatKg(c)}<small> กก.</small></>}</span>
                {selected && <Check size={16} strokeWidth={2.6} aria-hidden />}
              </div>
            )
          })}
        </div>,
        document.body,
      )}
    </>
  )
}
