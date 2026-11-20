import { useEffect, useState } from 'react'
import { Dumbbell, Minus, Plus } from 'lucide-react'
import { Sheet } from '../../ui/components/Sheet'
import { splitName } from '../logic'
import { useFit } from './FitContext'

/** URL ของรูปท่า (signed URL / blob URL) จำไว้ทั้ง session กันโหลดซ้ำทุกครั้งที่เรนเดอร์ */
const urlCache = new Map<string, Promise<string>>()
function useImageUrl(path: string | null): string | null {
  const { repo } = useFit()
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    if (!path) { setUrl(null); return }
    let alive = true
    let p = urlCache.get(path)
    if (!p) {
      p = repo.imageUrl(path)
      urlCache.set(path, p)
      p.catch(() => urlCache.delete(path)) // เน็ตหลุด/ลิงก์หมดอายุ → ครั้งหน้าลองใหม่
      // signed URL อายุ 1 ชม. — ล้างก่อนหมด
      window.setTimeout(() => urlCache.delete(path), 50 * 60_000)
    }
    p.then((u) => alive && setUrl(u), () => alive && setUrl(null))
    return () => { alive = false }
  }, [path, repo])
  return url
}

/**
 * รูปท่า 2 จังหวะ — มีครบสองรูปจะสลับไปมาให้ดูเหมือนขยับ
 * ยังไม่มีรูป = ช่องว่างรอใส่รูป (เจ้านายสั่งให้เว้นที่ไว้)
 */
export function ExerciseImage({ startPath, endPath, size = 64, label, bare = false }: { startPath: string | null; endPath: string | null; size?: number | 'fill'; label: string; bare?: boolean }) {
  const a = useImageUrl(startPath)
  const b = useImageUrl(endPath)
  const [phase, setPhase] = useState(0)
  const both = !!a && !!b
  useEffect(() => {
    if (!both) return
    const id = window.setInterval(() => setPhase((p) => 1 - p), 900)
    return () => window.clearInterval(id)
  }, [both])
  const src = both ? (phase ? b : a) : a ?? b
  return (
    <span className={`fit-img${src ? '' : ' is-empty'}${bare ? ' bare' : ''}`} style={size === 'fill' ? undefined : { width: size, height: size }} role="img" aria-label={src ? `รูปท่า ${label}` : `ยังไม่มีรูปท่า ${label}`}>
      {src ? <img src={src} alt="" draggable={false} /> : <><Dumbbell size={size === 'fill' ? 56 : Math.round(size * 0.32)} strokeWidth={1.4} />{(size === 'fill' || size >= 60) && <small>รูปท่า</small>}</>}
    </span>
  )
}

/** ปุ่ม −/+ สำหรับตัวเลขในแผน (ไม่ต้องพิมพ์) */
export function Stepper({ label, value, display, min, max, step = 1, onChange }: {
  label: string; value: number; display?: string; min: number; max: number; step?: number; onChange: (v: number) => void
}) {
  return (
    <div className="fit-step">
      <button type="button" aria-label={`ลด${label}`} disabled={value <= min} onClick={() => onChange(Math.max(min, value - step))}><Minus size={16} /></button>
      <div><small>{label}</small><b className="num">{display ?? value}</b></div>
      <button type="button" aria-label={`เพิ่ม${label}`} disabled={value >= max} onClick={() => onChange(Math.min(max, value + step))}><Plus size={16} /></button>
    </div>
  )
}

/** ยังไม่มีแผน: ใส่แผน Push/Pull/Leg ของเจ้านายในแตะเดียว หรือไปสร้างเอง */
export function EmptyPlan({ onOpenPlan }: { onOpenPlan?: () => void }) {
  const { repo, act, busy } = useFit()
  return (
    <div className="panel fit-empty">
      <p>ยังไม่มีแผนฝึกเลย เริ่มจากแผนที่เจ้านายใช้อยู่ได้ทันที</p>
      <ul>
        <li><b>Push</b> จันทร์ · พฤหัส</li>
        <li><b>Pull</b> อังคาร · ศุกร์</li>
        <li><b>Leg</b> เสาร์</li>
        <li>พุธ · อาทิตย์ พัก</li>
      </ul>
      <button type="button" className="btn primary fit-holo" disabled={busy} onClick={() => void act(async () => {
        const { applyDefaultPlan } = await import('../seed')
        await applyDefaultPlan(repo)
      }, 'ใส่แผน Push/Pull/Leg แล้ว')}>ใช้แผน Push / Pull / Leg</button>
      {onOpenPlan && <button type="button" className="btn ghost" onClick={onOpenPlan}>สร้างแผนเอง</button>}
    </div>
  )
}

/** เลือกชุดที่จะเล่นวันนี้ (เล่นแทน/ชดเชย) — ตารางสัปดาห์ไม่เลื่อน */
export function TemplatePicker({ scheduledId, onPick, onClose }: { scheduledId: string | null; onPick: (templateId: string) => void; onClose: () => void }) {
  const { data, busy } = useFit()
  const templates = data?.templates ?? []
  return (
    <Sheet title="เลือกชุดที่จะเล่นวันนี้" onClose={onClose}>
      <p className="muted" style={{ marginTop: 0, fontSize: 13.5 }}>ตารางสัปดาห์ไม่เลื่อน · ประวัติจะบันทึกว่าเล่นชุดอื่นแทน</p>
      {templates.map((t) => (
        <button key={t.id} type="button" className="btn ghost" disabled={busy} onClick={() => onPick(t.id)}>
          {t.name}{t.id === scheduledId ? ' (ตามแผน)' : ''} · {data?.exercises.filter((e) => e.templateId === t.id).length ?? 0} ท่า
        </button>
      ))}
    </Sheet>
  )
}

/** ชื่อท่า: ภาษาอังกฤษเป็นหัว · ชื่อกล้ามเนื้อภาษาไทยเป็นบรรทัดรอง (ไม่ตัดบรรทัดกลางวงเล็บ) */
export function ExName({ name, className }: { name: string; className?: string }) {
  const { main, sub } = splitName(name)
  return <span className={`fit-name${className ? ` ${className}` : ''}`}><span className="fit-name-main">{main}</span>{sub && <>{' '}<span className="fit-name-sub">{sub}</span></>}</span>
}
