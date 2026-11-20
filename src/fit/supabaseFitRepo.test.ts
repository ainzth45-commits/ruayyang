// isReady: ตัดสินว่าแอปจริงจะแสดงสวิตช์โหมดฟิตไหม (ยังไม่รัน migration = ไม่แสดง)
import { describe, expect, it, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { SupabaseFitRepo } from './supabaseFitRepo'

function client(result: { error: { code?: string; message: string } | null } | Error) {
  const limit = vi.fn(async () => { if (result instanceof Error) throw result; return result })
  const select = vi.fn(() => ({ limit }))
  const from = vi.fn(() => ({ select }))
  return { sb: { from } as unknown as SupabaseClient, from, select }
}

describe('SupabaseFitRepo.isReady', () => {
  it('is ready when the fit table answers', async () => {
    const c = client({ error: null })
    expect(await new SupabaseFitRepo(c.sb).isReady()).toBe(true)
    expect(c.from).toHaveBeenCalledWith('fit_templates')
    expect(c.select).toHaveBeenCalledWith('id', { head: true, count: 'exact' })
  })
  it('is not ready when the migration has not run (table missing)', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(await new SupabaseFitRepo(client({ error: { code: 'PGRST205', message: "Could not find the table 'public.fit_templates'" } }).sb).isReady()).toBe(false)
    expect(await new SupabaseFitRepo(client({ error: { code: '42P01', message: 'relation "fit_templates" does not exist' } }).sb).isReady()).toBe(false)
  })
  it('stays hidden instead of throwing when the check itself fails', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(await new SupabaseFitRepo(client({ error: { code: '500', message: 'boom' } }).sb).isReady()).toBe(false)
    expect(await new SupabaseFitRepo(client(new Error('Failed to fetch')).sb).isReady()).toBe(false)
  })
})
