-- Batas keras video AI berbayar: maksimal Rp30.000/bulan (keputusan Rio
-- 18 Des 2026, sebelum pemasukan monet masuk). Agen Produksi dan semua
-- jalur generate berbayar wajib memeriksa sisa batas sebelum generate;
-- bila perkiraan biaya melewati sisa, generate ditolak dan ditawarkan
-- animasi 2D bergerak gratis.
--
-- Keamanan pola video_model_keys: RLS aktif tanpa policy, privilege
-- dicabut dari anon/authenticated, hanya service_role (Edge Function
-- video-model-settings) yang membaca/menulis. Browser hanya menerima
-- ringkasan batas/terpakai/sisa.

CREATE TABLE IF NOT EXISTS public.video_ai_budget_settings (
  id integer PRIMARY KEY CHECK (id = 1),
  monthly_limit_idr integer NOT NULL DEFAULT 30000 CHECK (monthly_limit_idr >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text
);

INSERT INTO public.video_ai_budget_settings (id, monthly_limit_idr)
VALUES (1, 30000)
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.video_ai_usage (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_key text UNIQUE,
  provider text NOT NULL,
  model text,
  seconds numeric,
  cost_idr integer NOT NULL CHECK (cost_idr >= 0),
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Pemakaian nyata bulan ini: klip tes AIport 5 detik, 18 Des 2026,
-- kredit bawaan terpakai Rp4.750 (saldo Rp5.000 -> Rp250).
INSERT INTO public.video_ai_usage (source_key, provider, model, seconds, cost_idr, note, created_at)
VALUES (
  'aiport-test-2026-12-18',
  'aiport',
  'aiport-minimax-h3-enhanced',
  5,
  4750,
  'Klip tes Vegetable World 5 detik via AIport (kredit bawaan)',
  '2026-12-18T07:38:00Z'
)
ON CONFLICT (source_key) DO NOTHING;

ALTER TABLE public.video_ai_budget_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.video_ai_budget_settings FROM PUBLIC;
REVOKE ALL ON TABLE public.video_ai_budget_settings FROM anon;
REVOKE ALL ON TABLE public.video_ai_budget_settings FROM authenticated;
GRANT ALL ON TABLE public.video_ai_budget_settings TO service_role;

ALTER TABLE public.video_ai_usage ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.video_ai_usage FROM PUBLIC;
REVOKE ALL ON TABLE public.video_ai_usage FROM anon;
REVOKE ALL ON TABLE public.video_ai_usage FROM authenticated;
GRANT ALL ON TABLE public.video_ai_usage TO service_role;

COMMENT ON TABLE public.video_ai_budget_settings IS
  'Batas keras bulanan video AI berbayar (rupiah), service_role only.';
COMMENT ON TABLE public.video_ai_usage IS
  'Catatan pemakaian video AI berbayar per generate, service_role only.';
