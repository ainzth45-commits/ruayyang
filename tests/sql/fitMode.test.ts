// โหมดฟิต: รัน migration จริงบน PGlite แล้วตรวจ RLS · FK ข้ามผู้ใช้ · ข้อจำกัดข้อมูล · ที่เก็บรูปส่วนตัว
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
const plan = JSON.stringify({ name: 'Push', exercises: [] })

beforeAll(async () => {
  db = new PGlite()
  await db.exec(`
    create role anon nologin; create role authenticated nologin;
    create schema auth; create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    grant usage on schema auth,public to anon,authenticated;
    create schema storage;
    create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
    create function storage.foldername(name text) returns text[] language sql immutable as
      $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
    alter table storage.objects enable row level security;
    grant usage on schema storage to authenticated;
    grant select, insert, delete on storage.objects to authenticated;
    insert into auth.users values ('${A}'),('${B}');
  `)
  await db.exec(mig('20261120090000_fit_mode.sql'))
  await db.exec(mig('20261129090000_fit_quick_log.sql'))
})
afterAll(async () => { await db?.close() })

async function template(user: string, name = 'Push') {
  return String((await as(user, 'insert into fit_templates(name) values($1) returning id', [name])).rows[0].id)
}

describe('fit mode schema', () => {
  it('keeps every fit table private to its owner and closed to anon', async () => {
    const t = await template(A)
    await as(A, `insert into fit_exercises(template_id,name,sets,reps_min,reps_max,weight_g,rest_sec) values($1,'Incline Dumbbell Bench Press',4,8,10,12000,120)`, [t])
    await as(A, 'insert into fit_schedule(weekday,template_id) values(1,$1)', [t])
    await as(A, 'insert into fit_settings default values')
    const s = String((await as(A, `insert into fit_sessions(date,template_id,plan,started_at) values('2026-11-23',$1,$2::jsonb,'2026-11-23T11:00:00Z') returning id`, [t, plan])).rows[0].id)
    await as(A, `insert into fit_sets(session_id,exercise_id,set_no,reps,weight_g,logged_at) values($1,gen_random_uuid(),1,10,12000,'2026-11-23T11:02:00Z')`, [s])
    for (const table of ['fit_templates', 'fit_exercises', 'fit_schedule', 'fit_settings', 'fit_sessions', 'fit_sets']) {
      expect((await as(A, `select count(*)::int as n from ${table}`)).rows[0].n, table).toBe(1)
      expect((await as(B, `select count(*)::int as n from ${table}`)).rows[0].n, table).toBe(0)
      await expect(as(null, `select * from ${table}`), table).rejects.toThrow(/permission denied/)
    }
    expect((await as(B, `update fit_sets set reps = 99`)).affectedRows).toBe(0)
    expect((await as(B, `delete from fit_sessions`)).affectedRows).toBe(0)
    expect((await as(A, 'select reps from fit_sets')).rows).toEqual([{ reps: 10 }])
  })

  it('rejects rows written for another user or pointing at another user plan', async () => {
    const mine = await template(A, 'Pull')
    const theirs = await template(B, 'Pull B')
    await expect(as(A, `insert into fit_templates(user_id,name) values('${B}','แอบใส่')`)).rejects.toThrow(/row-level security/)
    await expect(as(A, `insert into fit_exercises(template_id,name,sets,reps_min,reps_max) values($1,'Row',3,8,10)`, [theirs])).rejects.toThrow(/foreign key/)
    await expect(as(A, 'insert into fit_schedule(weekday,template_id) values(2,$1)', [theirs])).rejects.toThrow(/foreign key/)
    const sessionB = String((await as(B, `insert into fit_sessions(date,plan,started_at) values('2026-11-24',$1::jsonb,now()) returning id`, [plan])).rows[0].id)
    await expect(as(A, `insert into fit_sets(session_id,exercise_id,set_no,reps) values($1,gen_random_uuid(),1,8)`, [sessionB])).rejects.toThrow(/foreign key/)
    expect(mine).toBeTruthy()
  })

  it('validates plan numbers, settings and timestamps', async () => {
    const t = await template(A, 'Leg')
    const bad = (sql: string, params: unknown[] = []) => expect(as(A, sql, params)).rejects.toThrow(/check constraint|violates/)
    await bad(`insert into fit_exercises(template_id,name,sets,reps_min,reps_max) values($1,'x',0,8,10)`, [t])
    await bad(`insert into fit_exercises(template_id,name,sets,reps_min,reps_max) values($1,'x',3,12,10)`, [t])
    await bad(`insert into fit_exercises(template_id,name,sets,reps_min,reps_max) values($1,'   ',3,8,10)`, [t])
    await bad(`insert into fit_exercises(template_id,name,sets,reps_min,reps_max,video_url) values($1,'x',3,8,10,'javascript:alert(1)')`, [t])
    await bad(`insert into fit_exercises(template_id,name,sets,reps_min,reps_max,rest_sec) values($1,'x',3,8,10,901)`, [t])
    await bad(`insert into fit_schedule(weekday) values(8)`)
    await bad(`update fit_settings set weights_g = '{}'`)
    await bad(`update fit_settings set weights_g = '{2000,-1}'`)
    await bad(`insert into fit_sessions(date,plan,started_at,ended_at) values('2026-11-25',$1::jsonb,'2026-11-25T11:00:00Z','2026-11-25T10:00:00Z')`, [plan])
    await bad(`insert into fit_sessions(date,plan,started_at) values('2026-11-26','[]'::jsonb,now())`)
    const s = String((await as(A, `insert into fit_sessions(date,plan,started_at) values('2026-11-27',$1::jsonb,now()) returning id`, [plan])).rows[0].id)
    await bad(`insert into fit_sets(session_id,exercise_id,set_no,reps,logged_at,rest_until) values($1,gen_random_uuid(),1,8,'2026-11-27T11:00:00Z','2026-11-27T10:59:00Z')`, [s])
    // ตารางสัปดาห์: ลบชุดแล้ววันนั้นกลายเป็นวันพัก ไม่ลบทั้งแถว
    await as(A, 'insert into fit_schedule(weekday,template_id) values(6,$1)', [t])
    await as(A, 'delete from fit_templates where id=$1', [t])
    expect((await as(A, 'select template_id from fit_schedule where weekday=6')).rows).toEqual([{ template_id: null }])
  })

  it('allows one session per day and removes its sets with it', async () => {
    const s = String((await as(A, `insert into fit_sessions(date,plan,started_at) values('2026-11-28',$1::jsonb,now()) returning id`, [plan])).rows[0].id)
    await expect(as(A, `insert into fit_sessions(date,plan,started_at) values('2026-11-28',$1::jsonb,now())`, [plan])).rejects.toThrow(/duplicate key/)
    const ex = '33333333-3333-3333-3333-333333333333'
    await as(A, 'insert into fit_sets(session_id,exercise_id,set_no,reps) values($1,$2,1,8)', [s, ex])
    await expect(as(A, 'insert into fit_sets(session_id,exercise_id,set_no,reps) values($1,$2,1,9)', [s, ex])).rejects.toThrow(/duplicate key/)
    await as(A, 'delete from fit_sessions where id=$1', [s])
    expect((await as(A, 'select count(*)::int as n from fit_sets where session_id=$1', [s])).rows[0].n).toBe(0)
  })

  it('keeps exercise images in a private bucket scoped to the owner folder', async () => {
    expect((await db.query('select public, allowed_mime_types from storage.buckets where id = $1', ['fit-images'])).rows).toEqual([{ public: false, allowed_mime_types: ['image/jpeg', 'image/png', 'image/webp'] }])
    await as(A, `insert into storage.objects(bucket_id,name) values('fit-images','${A}/exercises/a.jpg')`)
    await expect(as(A, `insert into storage.objects(bucket_id,name) values('fit-images','${B}/exercises/b.jpg')`)).rejects.toThrow(/row-level security/)
    expect((await as(B, `select name from storage.objects where bucket_id='fit-images'`)).rows).toEqual([])
    expect((await as(A, `select name from storage.objects where bucket_id='fit-images'`)).rows).toEqual([{ name: `${A}/exercises/a.jpg` }])
  })

  it('stores a hand-logged day without a start time, still owner-only, and keeps end ≥ start once started', async () => {
    const s = String((await as(A, `insert into fit_sessions(date,plan,started_at) values('2026-11-29',$1::jsonb,null) returning id`, [plan])).rows[0].id)
    await as(A, `update fit_sessions set ended_at='2026-11-29T02:05:00Z' where id=$1`, [s]) // บันทึกเองครบ
    expect((await as(A, 'select started_at, ended_at from fit_sessions where id=$1', [s])).rows[0]).toMatchObject({ started_at: null })
    expect((await as(B, 'select id from fit_sessions where id=$1', [s])).rows).toEqual([])
    expect((await as(B, `update fit_sessions set started_at=now() where id=$1`, [s])).affectedRows).toBe(0)
    await expect(as(A, `update fit_sessions set started_at='2026-11-29T11:00:00Z' where id=$1`, [s])).rejects.toThrow(/check/)
    await as(A, `update fit_sessions set ended_at=null, started_at='2026-11-29T11:00:00Z' where id=$1`, [s])
    // วันที่นับว่าฝึกแล้ว (Edge Function ใช้เงื่อนไขเดียวกัน)
    const trained = await as(A, `select date::text from fit_sessions where date between '2026-11-29' and '2026-11-29' and (started_at is not null or ended_at is not null)`)
    expect(trained.rows).toEqual([{ date: '2026-11-29' }])
  })
})
