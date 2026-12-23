-- DANA Enterprise sebagai gateway pembelian CreatorOS.
-- Kredensial DANA (Merchant ID, Client ID, private key merchant,
-- public key DANA) diisi pemilik lewat dashboard Pembelian & Paket
-- dan tersimpan terenkripsi di billing_settings, sama seperti
-- Midtrans/Xendit. Di sini cukup longgarkan payment_method.

ALTER TABLE public.billing_orders
  DROP CONSTRAINT IF EXISTS billing_orders_payment_method_check;
ALTER TABLE public.billing_orders
  ADD CONSTRAINT billing_orders_payment_method_check
  CHECK (payment_method IN ('manual','midtrans','xendit','dana'));
