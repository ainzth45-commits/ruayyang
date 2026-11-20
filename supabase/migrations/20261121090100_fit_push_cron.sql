-- ตั้งเวลาส่งแจ้งเตือนวันฝึกทุกวัน 17:00 เวลาไทย (= 10:00 UTC) → เรียก Edge Function fit-reminder
-- ต้องมีความลับใน Vault ก่อน (สร้างแยก ไม่ใส่ในไฟล์นี้):
--   fit_reminder_url    = https://<ref>.supabase.co/functions/v1/fit-reminder
--   fit_reminder_secret = ค่าสุ่มเดียวกับ secret FIT_REMINDER_SECRET ของฟังก์ชัน
-- ฟังก์ชันตรวจ x-cron-secret เอง (deploy แบบ --no-verify-jwt) · ไม่ใช้ service key ใน cron
-- ไฟล์นี้ใช้ส่วนเสริมของ Supabase (pg_cron/pg_net/vault) จึงไม่รันในเทส PGlite
create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.schedule(
  'fit-reminder-1700',
  '0 10 * * *',
  $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'fit_reminder_url'),
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'fit_reminder_secret')
    ),
    body := '{"mode":"cron"}'::jsonb,
    timeout_milliseconds := 30000
  );
  $$
);
