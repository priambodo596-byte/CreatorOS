-- Caption TikTok penuh di riwayat upload.
-- API draft inbox TikTok (video.upload) hanya menerima file video
-- (source_info), tanpa post_info/judul/deskripsi, jadi caption harus
-- tersimpan utuh di CreatorOS untuk disalin manual ke aplikasi TikTok.
-- Kolom title lama hanya potongan 500 karakter.
ALTER TABLE public.tiktok_uploads
  ADD COLUMN IF NOT EXISTS caption text;

UPDATE public.tiktok_uploads
SET caption = title
WHERE caption IS NULL AND title IS NOT NULL;

COMMENT ON COLUMN public.tiktok_uploads.caption IS
  'Full TikTok caption prepared in CreatorOS; inbox draft API cannot carry it, creator pastes it in the TikTok app.';
