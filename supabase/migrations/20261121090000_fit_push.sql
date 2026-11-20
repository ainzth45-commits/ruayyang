-- แจ้งเตือนวันฝึก 17:00 (Web Push) — เก็บเครื่องที่รับแจ้งเตือน + บันทึกการส่ง กันส่งซ้ำวันเดียวกัน

-- เครื่องที่ลงทะเบียนรับแจ้งเตือน (ข้อมูลจาก PushSubscription ของเบราว์เซอร์) — เห็นเฉพาะเจ้าของ
create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  endpoint text not null unique check (length(endpoint) between 10 and 1000 and endpoint ~ '^https://'),
  p256dh text not null check (length(p256dh) between 20 and 200),
  auth text not null check (length(auth) between 8 and 100),
  created_at timestamptz not null default now(),
  last_success_at timestamptz
);
create index push_subscriptions_user_idx on public.push_subscriptions (user_id);
alter table public.push_subscriptions enable row level security;
create policy own_rows on public.push_subscriptions for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke all on public.push_subscriptions from anon;
grant select, insert, update, delete on public.push_subscriptions to authenticated;

-- บันทึกว่าส่งแจ้งเตือนของวันไหนไปแล้ว — ใช้โดยฟังก์ชันหลังบ้าน (service role) เท่านั้น
create table public.fit_reminder_log (
  user_id uuid not null references auth.users (id) on delete cascade,
  date date not null,
  pending integer not null check (pending between 0 and 99),
  sent_at timestamptz not null default now(),
  primary key (user_id, date)
);
alter table public.fit_reminder_log enable row level security;
revoke all on public.fit_reminder_log from anon, authenticated;
