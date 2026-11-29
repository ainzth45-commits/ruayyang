-- บันทึกท่าที่เล่นเองระหว่างวัน โดยไม่กดเริ่มฝึก (เจ้านายสั่ง 29 พ.ย. 2026)
-- started_at = null → วันนั้นบันทึกเองอย่างเดียว ยังไม่ได้จับเวลา · กดเริ่มฝึกภายหลัง = ใส่ started_at
-- ended_at ของวันที่บันทึกเอง = เวลาที่บันทึกครบทุกท่า (นับว่าฝึกแล้ว จุดแดงหาย)
-- check เดิม (ended_at is null or ended_at >= started_at) ยังใช้ได้: started_at เป็น null = ผ่าน
-- ไม่ลบ/แก้ข้อมูลเดิม: แถวที่มีอยู่มี started_at ครบทุกแถวอยู่แล้ว
alter table public.fit_sessions alter column started_at drop not null;
