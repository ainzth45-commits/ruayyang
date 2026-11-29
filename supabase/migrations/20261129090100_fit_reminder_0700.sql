-- ย้ายเวลาแจ้งเตือนวันฝึกจาก 17:00 เป็น 07:00 เวลาไทย (= 00:00 UTC) — เจ้านายสั่ง 29 พ.ย. 2026
-- คำสั่งที่ cron เรียกเหมือนเดิมทุกอย่าง (ความลับอยู่ใน Vault) เปลี่ยนแค่เวลาและชื่องาน
-- ไฟล์นี้ใช้ pg_cron ของ Supabase จึงไม่รันในเทส PGlite
select cron.unschedule('fit-reminder-1700')
where exists (select 1 from cron.job where jobname = 'fit-reminder-1700');

select cron.schedule(
  'fit-reminder-0700',
  '0 0 * * *',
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
