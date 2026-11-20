import { useRef, useState } from 'react'
import { Check, ChevronDown, ChevronUp, ImagePlus, Plus, Trash2 } from 'lucide-react'
import { PageHeader } from '../../ui/components/PageHeader'
import { ConfirmButton, Sheet } from '../../ui/components/Sheet'
import { compressImage } from '../../ocr/image'
import { cleanVideoUrl, formatClock, formatKg, repsLabel } from '../logic'
import { WEEKDAYS, type FitExercise, type FitTemplate, type NewFitExercise, type Weekday } from '../types'
import { useFit } from './FitContext'
import { EmptyPlan, ExerciseImage, ExName, Stepper } from './parts'

const SHORT = ['', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส', 'อา']
const MAX_IMAGE_BYTES = 20 * 1024 * 1024

export function PlanScreen() {
  const { data, repo, act, busy } = useFit()
  const [day, setDay] = useState<Weekday | null>(null)
  const [templateEdit, setTemplateEdit] = useState<FitTemplate | 'new' | null>(null)
  const [exerciseEdit, setExerciseEdit] = useState<{ id?: string; templateId: string } | null>(null)
  if (!data) return <div className="page"><div className="loading"><div className="spinner" /></div></div>
  const { templates, exercises, schedule } = data
  const header = <PageHeader eyebrow="03 — Plan" title="แผนการฝึก" sub="ตั้งครั้งเดียว ใช้ทุกสัปดาห์ · สัปดาห์เริ่มวันจันทร์" />
  if (!templates.length) return <div className="page">{header}<EmptyPlan /><button type="button" className="btn ghost" style={{ marginTop: 12 }} onClick={() => setTemplateEdit('new')}><Plus size={18} />สร้างชุดท่าเอง</button>{templateEdit && <TemplateSheet template={templateEdit} onClose={() => setTemplateEdit(null)} />}</div>

  const nameOf = (id: string | null) => templates.find((t) => t.id === id)?.name ?? null
  const move = (list: FitExercise[], i: number, dir: -1 | 1) => act(async () => {
    const a = list[i]
    const b = list[i + dir]
    if (!a || !b) return
    // สลับลำดับ: ใช้ index ใหม่ทั้งชุด กันค่า sort ซ้ำกัน
    const order = [...list]
    order[i] = b
    order[i + dir] = a
    for (const [n, e] of order.entries()) if (e.sort !== n) await repo.saveExercise({ ...e, sort: n })
  })

  return (
    <div className="page">
      {header}
      <div className="section-head"><h2>ตารางสัปดาห์</h2></div>
      <div className="fit-week" role="group" aria-label="ตารางสัปดาห์">
        {WEEKDAYS.map((d) => {
          const n = nameOf(schedule[d])
          return (
            <button key={d} type="button" className={`fit-weekday${n ? ' on' : ''}`} onClick={() => setDay(d)} aria-label={`วัน${SHORT[d]}: ${n ?? 'พัก'} แตะเพื่อเปลี่ยน`}>
              <b>{SHORT[d]}</b><span>{n ?? 'พัก'}</span>
            </button>
          )
        })}
      </div>

      {templates.map((t) => {
        const list = exercises.filter((e) => e.templateId === t.id)
        return (
          <section key={t.id} className="section">
            <div className="section-head"><h2>{t.name}</h2><button type="button" className="aside fit-link" onClick={() => setTemplateEdit(t)}>แก้ชื่อ/ลบ</button></div>
            <div className="list">
              {list.map((e, i) => (
                <div key={e.id} className="fit-plan-row">
                  <button type="button" className="fit-plan-main" onClick={() => setExerciseEdit({ id: e.id, templateId: t.id })}>
                    <ExerciseImage startPath={e.imageStartPath} endPath={e.imageEndPath} label={e.name} size={44} />
                    <span className="fit-plan-text"><b><ExName name={e.name} /></b><small>{e.sets} × {repsLabel(e)}{e.weightG !== null ? ` · ${formatKg(e.weightG)} กก.` : ''} · พัก {formatClock(e.restSec)}</small></span>
                  </button>
                  <span className="fit-order">
                    <button type="button" aria-label={`เลื่อน ${e.name} ขึ้น`} disabled={busy || i === 0} onClick={() => void move(list, i, -1)}><ChevronUp size={16} /></button>
                    <button type="button" aria-label={`เลื่อน ${e.name} ลง`} disabled={busy || i === list.length - 1} onClick={() => void move(list, i, 1)}><ChevronDown size={16} /></button>
                  </span>
                </div>
              ))}
              <button type="button" className="fit-add-row" onClick={() => setExerciseEdit({ templateId: t.id })}><Plus size={16} />เพิ่มท่า</button>
            </div>
          </section>
        )
      })}
      <button type="button" className="btn ghost" style={{ marginTop: 18 }} onClick={() => setTemplateEdit('new')}><Plus size={18} />เพิ่มชุดท่า</button>

      {day && (
        <Sheet title={`วัน${SHORT[day]} เล่นชุดไหน`} onClose={() => setDay(null)}>
          {templates.map((t) => (
            <button key={t.id} type="button" className="btn ghost" aria-pressed={schedule[day] === t.id} disabled={busy}
              onClick={() => { setDay(null); void act(() => repo.setScheduleDay(day, t.id)) }}>{t.name}{schedule[day] === t.id && <Check size={18} aria-hidden />}</button>
          ))}
          <button type="button" className="btn ghost" disabled={busy} onClick={() => { setDay(null); void act(() => repo.setScheduleDay(day, null)) }}>พัก{schedule[day] === null && <Check size={18} aria-hidden />}</button>
        </Sheet>
      )}
      {templateEdit && <TemplateSheet template={templateEdit} onClose={() => setTemplateEdit(null)} />}
      {exerciseEdit && <ExerciseSheet target={exerciseEdit} onClose={() => setExerciseEdit(null)} />}
    </div>
  )
}

function TemplateSheet({ template, onClose }: { template: FitTemplate | 'new'; onClose: () => void }) {
  const { data, repo, act, busy } = useFit()
  const isNew = template === 'new'
  const [name, setName] = useState(isNew ? '' : template.name)
  const save = async () => {
    const sort = isNew ? (data?.templates.length ?? 0) : template.sort
    const ok = await act(() => repo.saveTemplate({ ...(isNew ? {} : { id: template.id }), name, sort }), isNew ? 'เพิ่มชุดท่าแล้ว' : 'บันทึกแล้ว')
    if (ok) onClose()
  }
  return (
    <Sheet title={isNew ? 'เพิ่มชุดท่า' : `แก้ชุด ${template.name}`} onClose={onClose}>
      <label className="field"><span>ชื่อชุด เช่น Push · Pull · Leg · Full body</span>
        <input className="input" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <button type="button" className="btn primary" disabled={busy || !name.trim()} onClick={() => void save()}>บันทึก</button>
      {!isNew && (
        <div style={{ marginTop: 12 }}>
          <ConfirmButton label="ลบชุดนี้และท่าทั้งหมดในชุด" confirmLabel="แตะอีกครั้งเพื่อลบ (ประวัติการฝึกยังอยู่)" disabled={busy} onConfirm={() => void act(async () => {
            const warning = await repo.deleteTemplate(template.id)
            onClose()
            if (warning) throw new Error(warning)
          }, 'ลบชุดท่าแล้ว')} />
        </div>
      )}
    </Sheet>
  )
}

const blank = (templateId: string, sort: number): NewFitExercise => ({
  templateId, name: '', sort, sets: 3, repsMin: 8, repsMax: 12, perSide: false, weightG: null, restSec: 90, note: null, videoUrl: null, imageStartPath: null, imageEndPath: null,
})

function ExerciseSheet({ target, onClose }: { target: { id?: string; templateId: string }; onClose: () => void }) {
  const { data, repo, act, busy } = useFit()
  const saved = target.id ? data?.exercises.find((e) => e.id === target.id) ?? null : null
  const siblings = data?.exercises.filter((e) => e.templateId === target.templateId) ?? []
  const [form, setForm] = useState<NewFitExercise>(() => (saved ? { ...saved } : blank(target.templateId, siblings.length)))
  const [video, setVideo] = useState(saved?.videoUrl ?? '')
  const [err, setErr] = useState<string | null>(null)
  const set = <K extends keyof NewFitExercise>(k: K, v: NewFitExercise[K]) => setForm((f) => ({ ...f, [k]: v }))
  const weights = [...new Set([...(data?.settings.weightsG ?? []), ...(form.weightG ? [form.weightG] : [])])].sort((a, b) => a - b)

  const save = async () => {
    const url = cleanVideoUrl(video)
    if (!url.ok) { setErr(url.error); return }
    setErr(null)
    const note = form.note?.replace(/[​-‍﻿]/g, '').trim().slice(0, 300) || null
    // รูปจัดการแยก (อัปโหลดทันที) — ใช้ path ล่าสุดจากข้อมูลจริง ไม่ทับด้วยค่าเก่าในฟอร์ม
    const ok = await act(() => repo.saveExercise({
      ...form, name: form.name.replace(/[​-‍﻿]/g, ''), note, videoUrl: url.value, ...(saved ? { id: saved.id, imageStartPath: saved.imageStartPath, imageEndPath: saved.imageEndPath } : {}),
    }), saved ? 'บันทึกท่าแล้ว' : 'เพิ่มท่าแล้ว')
    if (ok) onClose()
  }

  return (
    <Sheet title={saved ? `แก้ท่า` : 'เพิ่มท่า'} onClose={onClose}>
      <label className="field"><span>ชื่อท่า</span>
        <input className="input" maxLength={80} value={form.name} onChange={(e) => set('name', e.target.value)} placeholder="เช่น Goblet Squat" />
      </label>
      <div className="fit-steps">
        <Stepper label="เซ็ต" value={form.sets} min={1} max={20} onChange={(v) => set('sets', v)} />
        <Stepper label="พัก" value={form.restSec} display={formatClock(form.restSec)} min={0} max={900} step={15} onChange={(v) => set('restSec', v)} />
        <Stepper label="ครั้งต่ำสุด" value={form.repsMin} min={1} max={100} onChange={(v) => setForm((f) => ({ ...f, repsMin: v, repsMax: Math.max(v, f.repsMax) }))} />
        <Stepper label="ครั้งสูงสุด" value={form.repsMax} min={1} max={100} onChange={(v) => setForm((f) => ({ ...f, repsMax: v, repsMin: Math.min(v, f.repsMin) }))} />
      </div>
      <div className="switch"><span>นับครั้งต่อข้าง (เช่น One-Arm Row)</span><button type="button" className="toggle" role="switch" aria-checked={form.perSide} aria-label="นับครั้งต่อข้าง" onClick={() => set('perSide', !form.perSide)} /></div>
      <div className="fit-label">น้ำหนักตั้งต้น (กก.) — ตอนเล่นเปลี่ยนได้ทุกเซ็ต</div>
      <div className="fit-chips grid">
        {weights.map((g) => <button key={g} type="button" className="fit-chip num" aria-pressed={form.weightG === g} onClick={() => set('weightG', g)}>{formatKg(g)}</button>)}
        <button type="button" className="fit-chip wide" aria-pressed={form.weightG === null} onClick={() => set('weightG', null)}>ยังไม่ระบุ</button>
      </div>
      <label className="field" style={{ marginTop: 12 }}><span>ลิงก์ดูท่า (YouTube) — ไม่บังคับ</span>
        <input className={`input${err ? ' err' : ''}`} inputMode="url" maxLength={500} value={video} onChange={(e) => setVideo(e.target.value)} placeholder="https://youtu.be/…" />
        {err && <div className="err-text" role="alert">{err}</div>}
      </label>
      <label className="field"><span>โน้ต — ไม่บังคับ</span>
        <textarea className="input fit-textarea" maxLength={300} value={form.note ?? ''} onChange={(e) => set('note', e.target.value)} />
      </label>

      <div className="fit-label">รูปท่า 2 จังหวะ</div>
      {saved ? (
        <div className="fit-image-slots">
          <ImageSlot exercise={saved} slot="imageStartPath" label="จังหวะเริ่ม" />
          <ImageSlot exercise={saved} slot="imageEndPath" label="จังหวะสุด" />
        </div>
      ) : <p className="muted" style={{ fontSize: 13 }}>บันทึกท่าก่อน แล้วค่อยใส่รูป</p>}

      <button type="button" className="btn primary" style={{ marginTop: 16 }} disabled={busy || !form.name.trim()} onClick={() => void save()}>{saved ? 'บันทึกท่า' : 'เพิ่มท่า'}</button>
      {saved && (
        <div style={{ marginTop: 10 }}>
          <ConfirmButton label="ลบท่านี้" confirmLabel="แตะอีกครั้งเพื่อลบ (ประวัติยังอยู่)" disabled={busy} onConfirm={() => void act(async () => {
            const warning = await repo.deleteExercise(saved.id)
            onClose()
            if (warning) throw new Error(warning)
          }, 'ลบท่าแล้ว')} />
        </div>
      )}
    </Sheet>
  )
}

/** ช่องรูป 1 จังหวะ: อัปโหลดเข้า Supabase Storage แบบส่วนตัวทันที แล้วผูกกับท่า (ลบรูปเก่าให้) */
function ImageSlot({ exercise, slot, label }: { exercise: FitExercise; slot: 'imageStartPath' | 'imageEndPath'; label: string }) {
  const { data, repo, act, busy } = useFit()
  const input = useRef<HTMLInputElement>(null)
  const current = data?.exercises.find((e) => e.id === exercise.id) ?? exercise
  const path = current[slot]
  const attach = (patch: string | null) => act(async () => {
    const latest = (await repo.listExercises()).find((e) => e.id === exercise.id)
    if (!latest) throw new Error('ไม่พบท่านี้ อาจถูกลบไปแล้ว')
    const old = latest[slot]
    await repo.saveExercise({ ...latest, [slot]: patch })
    if (old && old !== patch) await repo.deleteImage(old).catch(() => {}) // ลบรูปเก่าไม่ได้ไม่เป็นไร รูปใหม่ผูกแล้ว
    return true
  }, patch ? `ใส่รูป${label}แล้ว` : `เอารูป${label}ออกแล้ว`)
  const pick = async (file: File) => {
    const uploaded = await act(async () => {
      if (!file.type.startsWith('image/') && !/\.(heic|heif|jpe?g|png|webp)$/i.test(file.name)) throw new Error('ไฟล์นี้ไม่ใช่รูปภาพ')
      if (file.size > MAX_IMAGE_BYTES) throw new Error('รูปใหญ่เกิน 20MB')
      return repo.uploadImage(await compressImage(file, 1024, 0.85))
    })
    if (!uploaded) return
    // ผูกกับท่าไม่สำเร็จ → ลบรูปที่เพิ่งอัป ไม่ให้ค้างใน storage
    if (!(await attach(uploaded))) await repo.deleteImage(uploaded).catch(() => {})
  }
  return (
    <div className="fit-image-slot">
      <ExerciseImage startPath={path} endPath={null} label={`${exercise.name} ${label}`} size={120} />
      <small>{label}</small>
      <input ref={input} type="file" accept="image/*,.heic,.heif" hidden aria-label={`เลือกรูป${label}`} onChange={(e) => {
        const f = e.target.files?.[0]
        e.target.value = ''
        if (f) void pick(f)
      }} />
      <div className="fit-image-btns">
        <button type="button" className="fit-tool" disabled={busy} onClick={() => input.current?.click()}><ImagePlus size={14} />{path ? 'เปลี่ยน' : 'ใส่รูป'}</button>
        {path && <button type="button" className="fit-tool danger" disabled={busy} aria-label={`เอารูป${label}ออก`} onClick={() => void attach(null)}><Trash2 size={14} /></button>}
      </div>
    </div>
  )
}
