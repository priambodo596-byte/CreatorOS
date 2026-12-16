-- P1-12: cabut kemampuan anon me-listing isi bucket creatoros-assets & clips.
--
-- Latar: migrasi 20260720023724 bermaksud mencegah listing bucket publik,
-- tetapi tetap membuat policy "read_public_creatoros_assets" FOR SELECT
-- TO anon USING (bucket_id = 'creatoros-assets'). Policy SELECT di
-- storage.objects adalah izin listing lewat Storage API, jadi anon bisa
-- me-list semua file (termasuk path berisi user id) meski komentarnya
-- bilang sebaliknya. Bucket `clips` sudah owner-only sejak 20260804065356,
-- tetapi ditegaskan ulang di sini agar hasil akhir tidak bergantung urutan.
--
-- Yang SENGAJA tidak diubah: kedua bucket tetap public = true. Kode
-- menyimpan dan menampilkan URL publik (getPublicUrl di lib/storage.ts,
-- lib/brand-assets.ts, lib/automation.ts, lib/thumbnail-studio.ts,
-- halaman publishing/clipper, thumbnail_url di draft, dsb). Menjadikan
-- bucket private sekarang akan mematahkan semua URL tersimpan itu.
-- Bucket publik tidak butuh policy SELECT untuk akses URL objek langsung,
-- jadi menghapus policy anon menghentikan listing tanpa mematahkan URL.
--
-- Sisa risiko / keputusan yang menunggu pemilik: siapa pun yang tahu URL
-- persis sebuah file tetap bisa mengunduhnya (sifat bucket publik).
-- Pindah ke private + signed URL butuh migrasi kode di semua pemakai
-- getPublicUrl dan data URL tersimpan; lakukan sebagai langkah terpisah
-- sebelum launching, bukan diam-diam di migrasi ini. Hal yang sama
-- berlaku untuk bucket publik lain (assets/avatars/thumbnails/videos).
--
-- Idempoten: aman dijalankan ulang.

-- 1. Hapus semua policy SELECT anon yang luas untuk kedua bucket.
DROP POLICY IF EXISTS "read_public_creatoros_assets" ON storage.objects;
DROP POLICY IF EXISTS "read_creatoros_assets" ON storage.objects;

-- 2. Authenticated hanya bisa list/read folder miliknya sendiri
--    (konvensi path kode: "<user_id>/...").
DROP POLICY IF EXISTS "read_own_creatoros_assets" ON storage.objects;
CREATE POLICY "read_own_creatoros_assets" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'creatoros-assets'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS "clips_select_own" ON storage.objects;
CREATE POLICY "clips_select_own" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'clips'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );
