// isReady: ตัดสินว่าแอปจริงจะแสดงสวิตช์โหมดฟิตไหม (ยังไม่รัน migration = ไม่แสดง)
// ใช้ supabase-js ตัวจริง + fetch ปลอม เพื่อให้ผ่านการแปลงคำตอบของ postgrest-js จริง (เคยพลาดเพราะ HEAD ไม่มี body)
import { createClient } from '@supabase/supabase-js'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { READY_TIMEOUT_MS, SupabaseFitRepo } from './supabaseFitRepo'

afterEach(() => vi.restoreAllMocks())

type Req = { method: string; url: string; signal?: AbortSignal | null; body?: string; prefer?: string }
function repoWith(respond: (req: Req) => Response | Promise<Response>) {
  const seen: Req[] = []
  const fakeFetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const headers = new Headers(init?.headers)
    const req = { method: (init?.method ?? 'GET').toUpperCase(), url: String(input instanceof Request ? input.url : input), signal: init?.signal, body: typeof init?.body === 'string' ? init.body : undefined, prefer: headers.get('prefer') ?? undefined }
    seen.push(req)
    return respond(req)
  }
  const sb = createClient('https://example.supabase.co', 'anon-test-key', { global: { fetch: fakeFetch as typeof fetch }, auth: { persistSession: false, autoRefreshToken: false } })
  return { repo: new SupabaseFitRepo(sb), seen }
}
const json = (status: number, body: unknown) => new Response(body === null ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const missingTable = (req: { method: string }) => req.method === 'HEAD'
  ? new Response(null, { status: 404 })
  : json(404, { code: 'PGRST205', details: null, hint: null, message: "Could not find the table 'public.fit_templates' in the schema cache" })

describe('SupabaseFitRepo.isReady (real postgrest-js)', () => {
  it('is NOT ready when the fit tables are missing (404 PGRST205)', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { repo, seen } = repoWith(missingTable)
    expect(await repo.isReady()).toBe(false)
    expect(seen[0].method).toBe('GET') // HEAD ไม่มี body → postgrest-js กลืน 404 เป็น 204
    expect(seen[0].url).toContain('/rest/v1/fit_templates')
  })

  it('is ready when the table answers, even with no visible rows (RLS / empty)', async () => {
    expect(await repoWith(() => json(200, [])).repo.isReady()).toBe(true)
    expect(await repoWith(() => json(200, [{ id: 'x' }])).repo.isReady()).toBe(true)
  })

  it('stays hidden instead of throwing when the server errors', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(await repoWith(() => json(500, { code: 'XX000', message: 'boom' })).repo.isReady()).toBe(false)
  })

  it('asks once and answers fast when the network is down (no automatic retries)', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { repo, seen } = repoWith(() => { throw new TypeError('Failed to fetch') })
    const t0 = Date.now()
    expect(await repo.isReady()).toBe(false)
    expect(seen).toHaveLength(1) // postgrest-js จะลองซ้ำ 3 รอบ (1+2+4 วิ) ถ้าไม่ปิด retry
    expect(Date.now() - t0).toBeLessThan(1000)
  })

  it('gives up after the time limit when the network hangs', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      const { repo, seen } = repoWith((req) => new Promise<Response>((_resolve, reject) => {
        req.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
      }))
      const result = repo.isReady()
      await vi.advanceTimersByTimeAsync(READY_TIMEOUT_MS + 10)
      expect(await result).toBe(false)
      expect(seen).toHaveLength(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('documents why HEAD is not used: postgrest-js turns a body-less 404 into success', async () => {
    const { repo } = repoWith(missingTable)
    const sb = (repo as unknown as { sb: ReturnType<typeof createClient> }).sb
    const head = await sb.from('fit_templates').select('id', { head: true, count: 'exact' }).limit(1)
    expect(head.error).toBeNull() // ถ้าวันหนึ่ง postgrest-js เลิกทำแบบนี้ เทสนี้จะแจ้งให้รู้
  })
})

describe('SupabaseFitRepo push subscriptions (real supabase-js)', () => {
  const keys = { endpoint: 'https://web.push.apple.com/QAbc123', p256dh: 'B'.padEnd(87, 'x'), auth: 'auth-secret-1234' }

  it('upserts the device by endpoint', async () => {
    const { repo, seen } = repoWith(() => json(201, null))
    await repo.savePushSubscription(keys)
    expect(seen).toHaveLength(1)
    expect(seen[0].method).toBe('POST')
    expect(seen[0].url).toContain('/rest/v1/push_subscriptions')
    expect(new URL(seen[0].url).searchParams.get('on_conflict')).toBe('endpoint')
    expect(seen[0].prefer).toContain('resolution=merge-duplicates')
    expect(JSON.parse(seen[0].body ?? '{}')).toEqual(keys)
  })

  it('rejects junk keys before touching the network', async () => {
    const { repo, seen } = repoWith(() => json(201, null))
    await expect(repo.savePushSubscription({ ...keys, endpoint: 'http://insecure.example/x' })).rejects.toThrow('ไม่ถูกต้อง')
    await expect(repo.savePushSubscription({ ...keys, p256dh: 'short' })).rejects.toThrow('ไม่ถูกต้อง')
    await expect(repo.savePushSubscription({ ...keys, auth: '' })).rejects.toThrow('ไม่ถูกต้อง')
    expect(seen).toHaveLength(0)
  })

  it('deletes the device by its exact endpoint', async () => {
    const { repo, seen } = repoWith(() => json(204, null))
    await repo.deletePushSubscription(keys.endpoint)
    expect(seen[0].method).toBe('DELETE')
    expect(new URL(seen[0].url).searchParams.get('endpoint')).toBe(`eq.${keys.endpoint}`)
  })

  it('sends a test push through the fit-reminder function and reports how many devices got it', async () => {
    const ok = repoWith(() => json(200, { users: 1, sent: 2, removed: 0 }))
    expect(await ok.repo.sendTestPush()).toBe(2)
    expect(ok.seen[0].method).toBe('POST')
    expect(ok.seen[0].url).toContain('/functions/v1/fit-reminder')
    expect(JSON.parse(ok.seen[0].body ?? '{}')).toEqual({ mode: 'test' })
    expect(await repoWith(() => json(200, {})).repo.sendTestPush()).toBe(0)
  })

  it('turns a function error into a Thai message', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await expect(repoWith(() => json(500, { error: 'failed' })).repo.sendTestPush()).rejects.toThrow('ทดลองแจ้งเตือนไม่สำเร็จ')
    await expect(repoWith(() => json(401, { error: 'unauthorized' })).repo.sendTestPush()).rejects.toThrow('ทดลองแจ้งเตือนไม่สำเร็จ')
  })
})
