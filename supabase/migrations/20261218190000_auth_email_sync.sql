-- Sinkronisasi Supabase Auth ke mail CreatorOS (2026-12-18).
-- SMTP kustom Auth memakai mail.creatoros.biz.id pengirim
-- halo@creatoros.biz.id, template verifikasi/reset memakai template
-- CreatorOS berlogo, dan konfirmasi email pendaftaran aktif.
-- Konfigurasi Auth dipasang lewat Management API dari sisi sistem;
-- Rio tidak perlu membuka dashboard Supabase.
-- Aturan verifikasi/reset di bawah ini mencerminkan keadaan itu:
-- aktif dan tersinkron, dikirim sistem Auth, bukan antrean Kotak Email.

UPDATE public.email_automation_rules
SET available = true,
    enabled = true,
    unavailable_reason = NULL,
    description = 'Aktif dan tersinkron: email konfirmasi pendaftaran dikirim otomatis dari halo@creatoros.biz.id memakai template CreatorOS berlogo. Pengguna baru wajib menekan tautan verifikasi sebelum bisa masuk.',
    updated_at = now()
WHERE key = 'verification';

UPDATE public.email_automation_rules
SET available = true,
    enabled = true,
    unavailable_reason = NULL,
    description = 'Aktif dan tersinkron: email tautan reset kata sandi dikirim otomatis dari halo@creatoros.biz.id memakai template CreatorOS berlogo saat pengguna memakai Lupa kata sandi.',
    updated_at = now()
WHERE key = 'password_reset';
