-- P2 audit (16 Des 2026): search_path tetap untuk fungsi trigger
-- set_updated_at_uploaded_videos, dan pencatatan keputusan policy UPDATE.
--
-- content_activities: sengaja TANPA policy UPDATE. Tabel ini log aktivitas
-- append-only (kode hanya insert + select di lib/content.ts dan
-- lib/dashboard.ts); baris log tidak boleh diubah setelah tertulis.
-- workflow_edges: sengaja TANPA policy UPDATE. Edge diganti dengan pola
-- delete + insert, dan tabel ini termasuk daftar tabel tak terpakai yang
-- menunggu keputusan drop dari Rio (P1-21) — tidak ditambah policy baru.
--
-- Idempoten: aman dijalankan ulang dan di database yang sebagian sudah
-- terbentuk manual.

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname = 'set_updated_at_uploaded_videos'
  ) THEN
    EXECUTE 'ALTER FUNCTION public.set_updated_at_uploaded_videos() '
         || 'SET search_path = pg_catalog, public';
  END IF;

  IF to_regclass('public.content_activities') IS NOT NULL THEN
    EXECUTE 'COMMENT ON TABLE public.content_activities IS '
         || '''Log aktivitas append-only: sengaja tanpa policy UPDATE (P2 audit 2026-12-16).''';
  END IF;

  IF to_regclass('public.workflow_edges') IS NOT NULL THEN
    EXECUTE 'COMMENT ON TABLE public.workflow_edges IS '
         || '''Sengaja tanpa policy UPDATE (delete+insert); menunggu keputusan drop P1-21.''';
  END IF;
END $$;
