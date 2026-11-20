-- โหมด "ฟิตยัง?" — แผนเวทเทรนนิ่ง + บันทึกการฝึก (ทุกแถวเป็นของ auth.uid() เท่านั้น)
-- น้ำหนักเก็บเป็นจำนวนเต็ม "กรัม" (แบบเดียวกับเงินที่ domain เป็นสตางค์) กันทศนิยมเพี้ยน
-- เวลาพัก/เวลาเปลี่ยนท่าเป็นวินาที · weekday แบบ ISO: 1 = จันทร์ … 7 = อาทิตย์

create table public.fit_templates (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 40),
  sort integer not null default 0,
  created_at timestamptz not null default now(),
  unique (user_id, id)
);

create table public.fit_exercises (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  template_id uuid not null,
  name text not null check (length(btrim(name)) between 1 and 80),
  sort integer not null default 0,
  sets smallint not null check (sets between 1 and 20),
  reps_min smallint not null check (reps_min between 1 and 100),
  reps_max smallint not null check (reps_max between 1 and 100),
  per_side boolean not null default false,
  weight_g integer check (weight_g between 0 and 500000),
  rest_sec integer not null default 90 check (rest_sec between 0 and 900),
  note text check (length(note) <= 300),
  video_url text check (length(video_url) <= 500 and video_url ~ '^https://'),
  image_start_path text check (length(image_start_path) <= 200),
  image_end_path text check (length(image_end_path) <= 200),
  created_at timestamptz not null default now(),
  check (reps_max >= reps_min),
  unique (user_id, id),
  foreign key (user_id, template_id) references public.fit_templates (user_id, id) on delete cascade
);

-- ตารางสัปดาห์: วันละ 1 ชุด (null = วันพัก)
create table public.fit_schedule (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  weekday smallint not null check (weekday between 1 and 7),
  template_id uuid,
  primary key (user_id, weekday),
  foreign key (user_id, template_id) references public.fit_templates (user_id, id) on delete set null (template_id)
);

create table public.fit_settings (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  transition_rest_sec integer not null default 120 check (transition_rest_sec between 0 and 900),
  weights_g integer[] not null default '{2000,4000,8000,12000,16000,20000}'
    check (cardinality(weights_g) between 1 and 20 and 0 < all (weights_g) and 500000 >= all (weights_g))
);

-- การฝึกวันละครั้ง · plan = สำเนาแผน ณ ตอนกดเริ่มฝึก (แก้แผนทีหลัง ประวัติไม่เพี้ยน)
create table public.fit_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  date date not null,
  template_id uuid,
  plan jsonb not null check (jsonb_typeof(plan) = 'object' and jsonb_typeof(plan -> 'exercises') = 'array' and pg_column_size(plan) <= 32768),
  started_at timestamptz not null,
  ended_at timestamptz,
  created_at timestamptz not null default now(),
  check (ended_at is null or ended_at >= started_at),
  unique (user_id, date),
  unique (user_id, id),
  foreign key (user_id, template_id) references public.fit_templates (user_id, id) on delete set null (template_id)
);

-- ผลแต่ละเซ็ต · exercise_id อ้างท่าในสำเนาแผน (ไม่ผูก FK เพราะท่าอาจถูกลบทีหลัง แต่ประวัติต้องอยู่)
-- logged_at / rest_until เก็บไว้คำนวณเวลารวมและเวลาเล่นต่อเซ็ตโดยประมาณ
create table public.fit_sets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  session_id uuid not null,
  exercise_id uuid not null,
  set_no smallint not null check (set_no between 1 and 20),
  reps smallint not null check (reps between 0 and 200),
  weight_g integer check (weight_g between 0 and 500000),
  logged_at timestamptz not null default now(),
  rest_until timestamptz,
  check (rest_until is null or rest_until >= logged_at),
  unique (session_id, exercise_id, set_no),
  foreign key (user_id, session_id) references public.fit_sessions (user_id, id) on delete cascade
);

create index fit_exercises_template_idx on public.fit_exercises (user_id, template_id, sort);
create index fit_sessions_user_date_idx on public.fit_sessions (user_id, date desc);
create index fit_sets_session_idx on public.fit_sets (user_id, session_id);
create index fit_sets_exercise_idx on public.fit_sets (user_id, exercise_id);

alter table public.fit_templates enable row level security;
alter table public.fit_exercises enable row level security;
alter table public.fit_schedule enable row level security;
alter table public.fit_settings enable row level security;
alter table public.fit_sessions enable row level security;
alter table public.fit_sets enable row level security;

create policy own_rows on public.fit_templates for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy own_rows on public.fit_exercises for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy own_rows on public.fit_schedule for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy own_rows on public.fit_settings for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy own_rows on public.fit_sessions for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy own_rows on public.fit_sets for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

revoke all on public.fit_templates, public.fit_exercises, public.fit_schedule, public.fit_settings, public.fit_sessions, public.fit_sets from anon;
grant select, insert, update, delete on public.fit_templates, public.fit_exercises, public.fit_schedule, public.fit_settings, public.fit_sessions, public.fit_sets to authenticated;

-- รูปท่าฝึก (ตัวละครหน้าเจ้านาย) = ข้อมูลส่วนตัว: bucket private, path = {user_id}/exercises/{uuid}.jpg
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('fit-images', 'fit-images', false, 3145728, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy fit_images_own_select on storage.objects for select to authenticated
  using (bucket_id = 'fit-images' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy fit_images_own_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'fit-images' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy fit_images_own_delete on storage.objects for delete to authenticated
  using (bucket_id = 'fit-images' and (storage.foldername(name))[1] = (select auth.uid())::text);
