-- Pembelian paket CreatorOS: halaman /beli, checkout akun terdaftar,
-- pembayaran manual/gateway (Midtrans/Xendit, kredensial diisi pemilik
-- lewat dashboard, terenkripsi server-side), dashboard pemilik.
-- Semua tabel service_role only kecuali billing_plans aktif yang
-- boleh dibaca publik untuk halaman pembelian.

CREATE TABLE IF NOT EXISTS public.billing_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  price_idr bigint NOT NULL DEFAULT 0 CHECK (price_idr >= 0),
  duration_days int NOT NULL DEFAULT 30 CHECK (duration_days > 0),
  features jsonb NOT NULL DEFAULT '[]'::jsonb,
  is_active boolean NOT NULL DEFAULT false,
  sort_order int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.billing_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_code text NOT NULL UNIQUE,
  user_id uuid NOT NULL,
  user_email text NOT NULL,
  plan_id uuid REFERENCES public.billing_plans(id) ON DELETE SET NULL,
  plan_name text NOT NULL,
  duration_days int NOT NULL,
  amount_idr bigint NOT NULL CHECK (amount_idr >= 0),
  status text NOT NULL DEFAULT 'pending_payment'
    CHECK (status IN ('pending_payment','paid','cancelled','expired','refunded')),
  payment_method text NOT NULL DEFAULT 'manual'
    CHECK (payment_method IN ('manual','midtrans','xendit')),
  payment_url text,
  gateway_ref text,
  instructions text NOT NULL DEFAULT '',
  buyer_note text NOT NULL DEFAULT '',
  confirmed_by text,
  paid_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_billing_orders_user
  ON public.billing_orders (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_billing_orders_status
  ON public.billing_orders (status, created_at DESC);

CREATE TABLE IF NOT EXISTS public.billing_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  user_email text NOT NULL,
  plan_id uuid REFERENCES public.billing_plans(id) ON DELETE SET NULL,
  plan_name text NOT NULL,
  order_id uuid REFERENCES public.billing_orders(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active','expired','cancelled')),
  starts_at timestamptz NOT NULL DEFAULT now(),
  ends_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_billing_subscriptions_user
  ON public.billing_subscriptions (user_id, ends_at DESC);

-- Pengaturan pembayaran pemilik. Kredensial gateway disimpan sebagai
-- ciphertext AES-GCM (pola video_model_keys), tidak pernah kembali
-- ke browser; yang tampil hanya status terisi/belum.
CREATE TABLE IF NOT EXISTS public.billing_settings (
  key text PRIMARY KEY,
  value jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text
);

ALTER TABLE public.billing_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.billing_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.billing_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.billing_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS billing_plans_public_read ON public.billing_plans;
CREATE POLICY billing_plans_public_read
  ON public.billing_plans FOR SELECT
  USING (is_active = true);
-- Tabel lain tanpa policy: anon/authenticated ditolak, service_role saja.

-- Contoh paket awal, TIDAK aktif: pemilik mengatur harga lalu
-- mengaktifkannya dari dashboard pemilik sebelum bisa dibeli.
INSERT INTO public.billing_plans (slug, name, description, price_idr, duration_days, features, is_active, sort_order)
VALUES
  ('starter', 'Starter', 'Untuk kreator yang baru mulai memakai agen CreatorOS.', 0, 30,
   '["Agen konten siap pakai","Pipeline Video dengan approval","Approval terpusat"]'::jsonb, false, 1),
  ('pro', 'Pro', 'Untuk kreator yang produksi rutin tiap hari.', 0, 30,
   '["Semua fitur Starter","Agen terjadwal harian","Analitik channel + arahan perbaikan"]'::jsonb, false, 2)
ON CONFLICT (slug) DO NOTHING;

INSERT INTO public.billing_settings (key, value)
VALUES ('payment', '{"gateway":"manual","manual_instructions":"","qris_image_url":"","midtrans_is_production":false}'::jsonb)
ON CONFLICT (key) DO NOTHING;
