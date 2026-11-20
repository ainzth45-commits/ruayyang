// แจ้งเตือนวันฝึก: เครื่องที่ลงทะเบียนเห็นเฉพาะเจ้าของ · บันทึกการส่งเข้าได้เฉพาะหลังบ้าน
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const A = '11111111-1111-1111-1111-111111111111'
const B = '22222222-2222-2222-2222-222222222222'
const mig = (f: string) => readFileSync(new URL(`../../supabase/migrations/${f}`, import.meta.url), 'utf8')
let db: PGlite

async function as(user: string | null, sql: string, params: unknown[] = []) {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub','${user ?? ''}',false); set role ${user ? 'authenticated' : 'anon'};`)
  try { return await db.query<Record<string, unknown>>(sql, params) }
  finally { await db.exec('reset role') }
}
const sub = (endpoint: string) => [endpoint, 'BPx'.padEnd(87, 'A'), 'authsecret1234']

beforeAll(async () => {
  db = new PGlite()
  await db.exec(`
    create role anon nologin; create role authenticated nologin;
    create schema auth; create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    grant usage on schema auth,public to anon,authenticated;
    insert into auth.users values ('${A}'),('${B}');
  `)
  await db.exec(mig('20261121090000_fit_push.sql'))
})
afterAll(async () => { await db?.close() })

describe('push subscriptions', () => {
  it('each user sees and edits only their own devices; anon has no access', async () => {
    await as(A, 'insert into push_subscriptions(endpoint,p256dh,auth) values($1,$2,$3)', sub('https://web.push.apple.com/a1'))
    await as(B, 'insert into push_subscriptions(endpoint,p256dh,auth) values($1,$2,$3)', sub('https://web.push.apple.com/b1'))
    expect((await as(A, 'select endpoint, user_id from push_subscriptions')).rows).toEqual([{ endpoint: 'https://web.push.apple.com/a1', user_id: A }])
    expect((await as(A, `delete from push_subscriptions where endpoint='https://web.push.apple.com/b1'`)).affectedRows).toBe(0)
    await expect(as(A, `insert into push_subscriptions(user_id,endpoint,p256dh,auth) values('${B}',$1,$2,$3)`, sub('https://web.push.apple.com/x'))).rejects.toThrow(/row-level security/)
    await expect(as(null, 'select * from push_subscriptions')).rejects.toThrow(/permission denied/)
  })

  it('rejects junk endpoints and keys, and the same device twice', async () => {
    await expect(as(A, 'insert into push_subscriptions(endpoint,p256dh,auth) values($1,$2,$3)', sub('http://insecure.example/x'))).rejects.toThrow(/check constraint/)
    await expect(as(A, 'insert into push_subscriptions(endpoint,p256dh,auth) values($1,$2,$3)', ['https://web.push.apple.com/a2', 'short', 'authsecret1234'])).rejects.toThrow(/check constraint/)
    await expect(as(A, 'insert into push_subscriptions(endpoint,p256dh,auth) values($1,$2,$3)', sub('https://web.push.apple.com/a1'))).rejects.toThrow(/duplicate key/)
  })

  it('keeps the send log for the server only (one row per user per day)', async () => {
    await expect(as(A, 'select * from fit_reminder_log')).rejects.toThrow(/permission denied/)
    await expect(as(null, 'select * from fit_reminder_log')).rejects.toThrow(/permission denied/)
    await db.query(`insert into fit_reminder_log(user_id,date,pending) values('${A}','2026-11-23',1)`)
    await expect(db.query(`insert into fit_reminder_log(user_id,date,pending) values('${A}','2026-11-23',2)`)).rejects.toThrow(/duplicate key/)
  })
})
