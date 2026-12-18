/*
# Logo aplikasi CreatorOS (Pengaturan > Halaman Utama)

Logo unggahan Rio disimpan di bucket publik creatoros-assets pada
folder <user_id>/app-logo/, URL publiknya dicatat di
landing_content.content.logoUrl (hanya landing editor yang bisa
mengubah baris itu, RLS migrasi 20261217090000).

Migrasi ini memperketat policy tulis bucket: folder app-logo hanya
boleh ditulis/dihapus akun yang emailnya terdaftar di
landing_editors (Rio). Folder lain tetap aturan lama (folder sendiri).
Publik hanya membaca gambar lewat URL publik bucket; tidak ada policy
SELECT baru, jadi listing bucket tetap tertutup.

Idempoten: policy di-drop dulu sebelum dibuat ulang.
*/

DROP POLICY IF EXISTS "insert_own_creatoros_assets" ON storage.objects;
CREATE POLICY "insert_own_creatoros_assets" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'creatoros-assets'
    AND (storage.foldername(name))[1] = auth.uid()::text
    AND (
      (storage.foldername(name))[2] IS DISTINCT FROM 'app-logo'
      OR EXISTS (
        SELECT 1 FROM public.landing_editors e
        WHERE e.email = (auth.jwt() ->> 'email')
      )
    )
  );

DROP POLICY IF EXISTS "update_own_creatoros_assets" ON storage.objects;
CREATE POLICY "update_own_creatoros_assets" ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id = 'creatoros-assets'
    AND (storage.foldername(name))[1] = auth.uid()::text
    AND (
      (storage.foldername(name))[2] IS DISTINCT FROM 'app-logo'
      OR EXISTS (
        SELECT 1 FROM public.landing_editors e
        WHERE e.email = (auth.jwt() ->> 'email')
      )
    )
  )
  WITH CHECK (
    bucket_id = 'creatoros-assets'
    AND (storage.foldername(name))[1] = auth.uid()::text
    AND (
      (storage.foldername(name))[2] IS DISTINCT FROM 'app-logo'
      OR EXISTS (
        SELECT 1 FROM public.landing_editors e
        WHERE e.email = (auth.jwt() ->> 'email')
      )
    )
  );

DROP POLICY IF EXISTS "delete_own_creatoros_assets" ON storage.objects;
CREATE POLICY "delete_own_creatoros_assets" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'creatoros-assets'
    AND (storage.foldername(name))[1] = auth.uid()::text
    AND (
      (storage.foldername(name))[2] IS DISTINCT FROM 'app-logo'
      OR EXISTS (
        SELECT 1 FROM public.landing_editors e
        WHERE e.email = (auth.jwt() ->> 'email')
      )
    )
  );
