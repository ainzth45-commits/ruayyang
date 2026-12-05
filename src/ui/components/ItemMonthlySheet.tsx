import { useEffect, useRef, useState } from 'react'
import { CalendarPlus, ChevronRight } from 'lucide-react'
import { entryStatus } from '../../domain/calc'
import { addMonths, monthLabel } from '../../domain/month'
import { extendItemOneMonth } from '../../domain/plan'
import type { MonthEntry, MonthKey, RecurringItem } from '../../domain/types'
import { useAction, useApp, useLoad } from '../store'
import { revealInScroller, scrollToTopInScroller } from '../viewport'
import { Money } from './Money'
import { Sheet } from './Sheet'

const STATUS_LABEL = { paid: 'จ่ายแล้ว', estimate: 'ยอดประมาณ', pending: 'รอจ่าย' } as const

/** ดูยอดที่ลงไว้ของรายการเดียวกันทุกเดือน โดยไม่สร้างหรือเขียนแผนเพิ่ม */
export function ItemMonthlySheet({ item: initial, currentMonth, focus, onSelect, onExtended, onAddMonth, onClose }: {
  item: RecurringItem
  currentMonth: MonthKey
  /** เดือนที่เพิ่งบันทึก → เลื่อนแถวนั้นขึ้นบนสุด + ไฮไลต์สั้นๆ (at = เวลาที่บันทึก ใช้แยกการบันทึกแต่ละครั้ง) */
  focus?: { month: MonthKey; at: number } | null
  onSelect: (entry: MonthEntry) => void
  /** ต่อเดือนแล้ว (เดือนสุดท้ายของรายการอาจเปลี่ยน) */
  onExtended?: (item: RecurringItem) => void
  /** กดเพิ่มเดือน → เปิดฟอร์มกรอกเดือนใหม่ (ร่าง ยอดตั้งต้นเท่าเดือนล่าสุด) · ไม่ส่งมา = เพิ่มทันทีแบบเดิม */
  onAddMonth?: (draft: MonthEntry) => void
  onClose: () => void
}) {
  const { repo } = useApp()
  const { busy, run } = useAction()
  const [item, setItem] = useState(initial)
  const currentRow = useRef<HTMLButtonElement>(null)
  const focusRow = useRef<HTMLButtonElement>(null)
  const scope = item.id
  const { data, loading, reload } = useLoad(async () => {
    // แก้ช่วงเริ่ม/เลิกรายการภายหลังได้ แต่รายการที่เคยลงไว้ยังเป็นประวัติ
    const entries = await repo.listEntries('2000-01', '9999-12')
    return {
      scope,
      entries: entries.filter((entry) => entry.itemId === item.id).sort((a, b) => a.month.localeCompare(b.month)),
    }
  }, [scope])
  const current = data?.scope === scope ? data : null
  const nextMonth = current ? (current.entries.length ? addMonths(current.entries[current.entries.length - 1].month, 1) : item.startMonth) : null

  const extend = () => {
    if (onAddMonth && current && nextMonth) {
      const last = current.entries.at(-1)
      return onAddMonth({ id: `new-${item.id}-${nextMonth}`, itemId: item.id, month: nextMonth, amount: last?.amount ?? item.defaultAmount, paid: false, note: null, receiptPath: null, receipts: [], receiptMode: null })
    }
    return run(async () => {
      const r = await extendItemOneMonth(repo, item)
      setItem(r.item)
      onExtended?.(r.item)
      reload()
    }, nextMonth ? `เพิ่ม ${monthLabel(nextMonth)} แล้ว` : 'เพิ่มแล้ว', 'save')
  }

  // เพิ่งบันทึกเดือนไหน → แถวนั้นขึ้นบนสุด ครั้งเดียวต่อการบันทึก (โหลดใหม่ทีหลังไม่ดึงกลับ) · ไม่งั้นให้เห็นเดือนปัจจุบัน (เหมือนเดิม)
  const focused = useRef<number | null>(null)
  useEffect(() => {
    if (focus) {
      if (focusRow.current && focused.current !== focus.at) {
        focused.current = focus.at
        scrollToTopInScroller(focusRow.current)
      }
      return
    }
    if (currentRow.current) revealInScroller(currentRow.current)
  }, [current, currentMonth, focus])

  return (
    <Sheet title={<span style={{ overflowWrap: 'anywhere' }}>ยอดแต่ละเดือน · {item.name}</span>} onClose={onClose}>
      <p className="muted" style={{ fontSize: 13, margin: '0 0 14px', overflowWrap: 'anywhere' }}>แตะเดือนเพื่อดูหรือแก้ยอดของเดือนนั้น</p>
      {!current ? (
        <div className="empty" role="status">
          {loading ? 'กำลังโหลด…' : <><p>โหลดประวัติรายการนี้ไม่สำเร็จ</p><button type="button" className="btn ghost" onClick={reload}>ลองโหลดอีกครั้ง</button></>}
        </div>
      ) : current.entries.length === 0 ? (
        <div className="empty">ยังไม่มีแผนรายเดือนของรายการนี้</div>
      ) : (
        <section className="list" aria-label="ยอดรายการนี้แต่ละเดือน">
          {current.entries.map((entry) => {
            const status = entryStatus(entry, item)
            const selected = entry.month === currentMonth
            const justSaved = focus?.month === entry.month
            return (
              <button
                key={entry.id}
                type="button"
                className={`row${justSaved ? ' just-saved' : ''}`}
                ref={justSaved ? focusRow : selected ? currentRow : undefined}
                aria-current={selected ? 'date' : undefined}
                style={{ gridTemplateColumns: 'minmax(0, 1fr) auto auto', background: selected ? 'var(--cream)' : undefined }}
                onClick={() => onSelect(entry)}
              >
                <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
                  <span className="title" style={{ display: 'block' }}>{monthLabel(entry.month)}</span>
                  {selected && <span className="meta-t" style={{ display: 'block' }}>เดือนที่กำลังดู</span>}
                  <span className={`chip ${status}`} style={{ marginTop: 6 }}>{STATUS_LABEL[status]}</span>
                </span>
                <Money v={entry.amount} className="amt" />
                <ChevronRight size={16} className="muted" aria-hidden />
              </button>
            )
          })}
        </section>
      )}
      {current && nextMonth && !item.archived && (
        <button type="button" className="btn ghost" style={{ marginTop: 14 }} disabled={busy} onClick={extend}>
          <CalendarPlus size={18} /> เพิ่มเดือน {monthLabel(nextMonth)}
        </button>
      )}
    </Sheet>
  )
}
