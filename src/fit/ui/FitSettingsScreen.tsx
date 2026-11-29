import { useEffect, useState } from 'react'
import { PageHeader } from '../../ui/components/PageHeader'
import { isSoundOn, play, setSoundOn } from '../../ui/sound'
import { formatClock, formatKg, parseWeightsInput } from '../logic'
import { isTickOn, setTickOn } from '../prefs'
import { useFit } from './FitContext'
import { Stepper } from './parts'
import { useApp } from '../../ui/store'
import { disablePush, enablePush, pushStatus, type PushStatus } from '../push'

export function FitSettingsScreen() {
  const { data, repo, act, busy } = useFit()
  const [rest, setRest] = useState(120)
  const [weights, setWeights] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const [sound, setSound] = useState(isSoundOn())
  const [tick, setTick] = useState(isTickOn())
  const settings = data?.settings
  useEffect(() => {
    if (!settings) return
    setRest(settings.transitionRestSec)
    setWeights(settings.weightsG.map(formatKg).join(', '))
  }, [settings])
  if (!data || !settings) return <div className="page"><div className="loading"><div className="spinner" /></div></div>

  const parsed = parseWeightsInput(weights)
  const dirty = rest !== settings.transitionRestSec || !parsed.ok || parsed.value.join() !== settings.weightsG.join()
  const save = () => {
    if (!parsed.ok) { setErr(parsed.error); return }
    setErr(null)
    void act(() => repo.saveSettings({ transitionRestSec: rest, weightsG: parsed.value }), 'บันทึกตั้งค่าการฝึกแล้ว')
  }
  const wakeLock = typeof navigator !== 'undefined' && 'wakeLock' in navigator

  return (
    <div className="page">
      <PageHeader eyebrow="04 — Settings" title="ตั้งค่าการฝึก" />
      <div className="section-head"><h2>เวลาพัก</h2></div>
      <Stepper label="พักเปลี่ยนท่า (หลังเซ็ตสุดท้ายของแต่ละท่า)" value={rest} display={formatClock(rest)} min={0} max={900} step={15} onChange={setRest} />
      <p className="muted fit-small">พักระหว่างเซ็ตตั้งแยกได้ทีละท่าในหน้าแผน · พักหลังเซ็ตสุดท้ายของวันใช้เวลาพักของท่านั้น แล้วจบการฝึกเมื่อพักหมด</p>

      <div className="section-head" style={{ marginTop: 22 }}><h2>ดัมเบล</h2></div>
      <label className="field"><span>น้ำหนักที่ปรับได้ (กก.) คั่นด้วยจุลภาค</span>
        <input className={`input num${err ? ' err' : ''}`} inputMode="decimal" value={weights} onChange={(e) => setWeights(e.target.value)} />
        {err && <div className="err-text" role="alert">{err}</div>}
      </label>
      <button type="button" className="btn primary" disabled={busy || !dirty} onClick={save}>บันทึก</button>

      <div className="section-head" style={{ marginTop: 22 }}><h2>เสียงและหน้าจอ</h2></div>
      <div className="switch"><span>เสียงในแอป (รวมเสียงพักหมด)</span><button type="button" className="toggle" role="switch" aria-checked={sound} aria-label="เสียง" onClick={() => { setSoundOn(!sound); setSound(!sound) }} /></div>
      <div className="switch"><span>เสียงนับทุกวินาทีระหว่างพัก</span><button type="button" className="toggle" role="switch" aria-checked={tick} aria-label="เสียงนับทุกวินาที" onClick={() => { setTickOn(!tick); setTick(!tick) }} /></div>
      <button type="button" className="btn ghost" onClick={() => play('rest')}>ลองฟังเสียงพักหมด</button>
      <p className="muted fit-small">{wakeLock ? 'ระหว่างฝึก จอจะไม่ดับเอง' : 'เครื่องนี้ไม่รองรับการกันจอดับ ระหว่างฝึกให้ตั้งล็อกจออัตโนมัติให้นานขึ้น'} · ถ้าเปิดโหมดเงียบ เสียงจะไม่ดัง</p>

      <NotifySection />
    </div>
  )
}

const STATUS_TEXT: Record<PushStatus, string> = {
  on: 'เปิดอยู่ · วันที่มีฝึกจะแจ้งเตือน 07:00 และขึ้นตัวเลขบนไอคอนแอป',
  off: 'ยังไม่เปิด',
  denied: 'เครื่องนี้ปิดการแจ้งเตือนของแอปไว้ · บน iPhone เปิดได้ที่ ตั้งค่า → การแจ้งเตือน → รวยยัง?',
  'needs-install': 'ใช้ได้เมื่อเปิดแอปจากไอคอนบนหน้าจอโฮม (Safari → แชร์ → เพิ่มไปยังหน้าจอโฮม)',
  unsupported: 'เครื่องหรือเบราว์เซอร์นี้ยังไม่รองรับแจ้งเตือน (iPhone ต้องเป็น iOS 16.4 ขึ้นไป)',
}

/** แจ้งเตือนวันฝึก 07:00 + ตัวเลขบนไอคอน (นับวันฝึกที่ค้าง หายเมื่อกดเริ่มฝึกหรือบันทึกเองครบ) */
function NotifySection() {
  const { repo } = useFit()
  const { toast } = useApp()
  const [status, setStatus] = useState<PushStatus | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => { void pushStatus().then(setStatus) }, [])
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    if (busy) return
    setBusy(true)
    try { await fn(); toast(ok) } catch (e) { toast((e as Error).message || 'ทำรายการไม่สำเร็จ', 'error') } finally {
      setBusy(false)
      setStatus(await pushStatus())
    }
  }
  return (
    <>
      <div className="section-head" style={{ marginTop: 22 }}><h2>แจ้งเตือนวันฝึก</h2></div>
      <div className="panel fit-notify">
        <p><b>07:00 ของวันที่มีฝึก</b> จะมีแจ้งเตือนเข้า iPhone และตัวเลขบนไอคอนแอปนับวันที่ค้างไว้ หายเมื่อกดเริ่มฝึก หรือบันทึกเองครบทุกท่า</p>
        <p className="muted fit-small" role="status">{status ? STATUS_TEXT[status] : 'กำลังเช็ก…'}</p>
        {status === 'off' && <button type="button" className="btn primary fit-holo" disabled={busy} onClick={() => void run(() => enablePush(repo), 'เปิดแจ้งเตือนแล้ว')}>เปิดแจ้งเตือน 07:00</button>}
        {status === 'on' && (
          <>
            <button type="button" className="btn ghost" disabled={busy} onClick={() => void run(async () => {
              const n = await repo.sendTestPush()
              if (n === 0) throw new Error('ไม่มีเครื่องที่รับแจ้งเตือนได้ ลองกดปิดแล้วเปิดแจ้งเตือนใหม่')
            }, 'ส่งแจ้งเตือนทดลองแล้ว')}>ทดลองแจ้งเตือน</button>
            <button type="button" className="btn ghost" disabled={busy} onClick={() => void run(() => disablePush(repo), 'ปิดแจ้งเตือนแล้ว')}>ปิดแจ้งเตือน</button>
          </>
        )}
      </div>
    </>
  )
}
