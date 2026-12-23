import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { getCorsHeaders } from "../_shared/cors.ts";
import {
  createDanaOrder,
  danaTimestamp,
  importDanaPrivateKey,
  importDanaPublicKey,
} from "../_shared/dana.ts";

// Pembelian paket CreatorOS.
// - Pembeli wajib akun terdaftar (JWT). Checkout membuat pesanan
//   tersimpan; harga diambil dari database, bukan dari browser.
// - Pemilik (allowlist landing_editors) mengontrol paket, pesanan,
//   konfirmasi pembayaran manual, dan pengaturan pembayaran.
// - Kredensial gateway (Midtrans/Xendit/DANA Enterprise) diisi pemilik lewat
//   dashboard, disimpan terenkripsi AES-GCM server-side, tidak
//   pernah kembali ke browser (hanya status terisi/belum).
// - Selama gateway belum diisi/diaktifkan, checkout berjalan
//   manual: instruksi transfer/QRIS dari pemilik, status menunggu
//   konfirmasi pemilik. UI menyatakan itu dengan jujur.

function json(req: Request, body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
  });
}

function svc() {
  return createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
    { auth: { persistSession: false } },
  );
}

async function currentUser(req: Request) {
  const h = req.headers.get("Authorization") ?? "";
  if (!h.startsWith("Bearer ")) {
    return { error: "Masuk atau buat akun dulu untuk membeli.", status: 401 } as const;
  }
  const token = h.slice(7).trim();
  const c = createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    Deno.env.get("SUPABASE_ANON_KEY") ?? "",
    { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false } },
  );
  const { data, error } = await c.auth.getUser(token);
  if (error || !data.user?.email) {
    return { error: "Sesi login tidak valid. Masuk lagi dulu.", status: 401 } as const;
  }
  return { id: data.user.id, email: data.user.email.toLowerCase() } as const;
}

async function isOwner(email: string): Promise<boolean> {
  const { data } = await svc().from("landing_editors").select("email");
  return (data ?? []).some((r) => String(r.email).toLowerCase() === email);
}

// --- Enkripsi kredensial gateway (AES-GCM, pola video-model-settings) ---

function b64encode(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}
function b64decode(s: string): Uint8Array {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
async function encryptionKey(): Promise<CryptoKey> {
  const raw = Deno.env.get("EMAIL_SETTINGS_ENCRYPTION_KEY") ?? "";
  if (!raw) throw new Error("Kunci enkripsi server belum terpasang.");
  const bytes = b64decode(raw.trim());
  if (bytes.length !== 32) throw new Error("Kunci enkripsi server tidak valid.");
  return crypto.subtle.importKey("raw", bytes as BufferSource, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}
async function encryptSecret(plain: string): Promise<{ ciphertext: string; iv: string }> {
  const key = await encryptionKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt({ name: "AES-GCM", iv: iv as BufferSource }, key, new TextEncoder().encode(plain));
  return { ciphertext: b64encode(new Uint8Array(cipher)), iv: b64encode(iv) };
}
async function decryptSecret(enc: { ciphertext: string; iv: string }): Promise<string> {
  const key = await encryptionKey();
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: b64decode(enc.iv) as BufferSource },
    key,
    b64decode(enc.ciphertext) as BufferSource,
  );
  return new TextDecoder().decode(plain);
}

// --- Pengaturan pembayaran ---

interface PaymentSettings {
  gateway: "manual" | "midtrans" | "xendit" | "dana";
  manual_instructions: string;
  qris_image_url: string;
  midtrans_is_production: boolean;
  midtrans_server_key_enc?: { ciphertext: string; iv: string };
  xendit_secret_key_enc?: { ciphertext: string; iv: string };
  xendit_callback_token_enc?: { ciphertext: string; iv: string };
  // DANA Enterprise: Merchant ID + Client ID (X-PARTNER-ID) adalah
  // identifier, ditampilkan kembali ke pemilik; private key merchant
  // dan public key DANA tersimpan terenkripsi, status saja yang tampil.
  dana_is_production: boolean;
  dana_merchant_id: string;
  dana_client_id: string;
  dana_sub_merchant_id: string;
  dana_external_store_id: string;
  dana_mcc: string;
  dana_private_key_enc?: { ciphertext: string; iv: string };
  dana_public_key_enc?: { ciphertext: string; iv: string };
}

async function loadSettings(): Promise<PaymentSettings> {
  const { data } = await svc().from("billing_settings").select("value").eq("key", "payment").maybeSingle();
  const v = (data?.value ?? {}) as Partial<PaymentSettings>;
  return {
    gateway: v.gateway === "midtrans" || v.gateway === "xendit" || v.gateway === "dana"
      ? v.gateway
      : "manual",
    manual_instructions: String(v.manual_instructions ?? ""),
    qris_image_url: String(v.qris_image_url ?? ""),
    midtrans_is_production: Boolean(v.midtrans_is_production),
    midtrans_server_key_enc: v.midtrans_server_key_enc,
    xendit_secret_key_enc: v.xendit_secret_key_enc,
    xendit_callback_token_enc: v.xendit_callback_token_enc,
    dana_is_production: Boolean(v.dana_is_production),
    dana_merchant_id: String(v.dana_merchant_id ?? ""),
    dana_client_id: String(v.dana_client_id ?? ""),
    dana_sub_merchant_id: String(v.dana_sub_merchant_id ?? ""),
    dana_external_store_id: String(v.dana_external_store_id ?? ""),
    dana_mcc: String(v.dana_mcc ?? ""),
    dana_private_key_enc: v.dana_private_key_enc,
    dana_public_key_enc: v.dana_public_key_enc,
  };
}

function publicSettings(s: PaymentSettings) {
  return {
    gateway: s.gateway,
    manualInstructions: s.manual_instructions,
    qrisImageUrl: s.qris_image_url,
    midtransIsProduction: s.midtrans_is_production,
    midtransConfigured: Boolean(s.midtrans_server_key_enc),
    xenditConfigured: Boolean(s.xendit_secret_key_enc),
    xenditCallbackConfigured: Boolean(s.xendit_callback_token_enc),
    danaIsProduction: s.dana_is_production,
    danaMerchantId: s.dana_merchant_id,
    danaClientId: s.dana_client_id,
    danaSubMerchantId: s.dana_sub_merchant_id,
    danaExternalStoreId: s.dana_external_store_id,
    danaMcc: s.dana_mcc,
    danaPrivateKeyConfigured: Boolean(s.dana_private_key_enc),
    danaPublicKeyConfigured: Boolean(s.dana_public_key_enc),
  };
}

async function activateSubscription(order: Record<string, unknown>, confirmedBy: string) {
  const db = svc();
  const now = new Date();
  // Perpanjangan: mulai dari akhir langganan aktif bila masih berjalan.
  const { data: current } = await db
    .from("billing_subscriptions")
    .select("ends_at")
    .eq("user_id", order.user_id)
    .eq("status", "active")
    .gt("ends_at", now.toISOString())
    .order("ends_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const starts = current ? new Date(current.ends_at) : now;
  const ends = new Date(starts.getTime() + Number(order.duration_days) * 86400_000);
  const { data: sub, error } = await db
    .from("billing_subscriptions")
    .insert({
      user_id: order.user_id,
      user_email: order.user_email,
      plan_id: order.plan_id,
      plan_name: order.plan_name,
      order_id: order.id,
      status: "active",
      starts_at: starts.toISOString(),
      ends_at: ends.toISOString(),
    })
    .select()
    .single();
  if (error) throw new Error(`Gagal mengaktifkan langganan: ${error.message}`);
  await db.from("billing_orders").update({
    status: "paid",
    paid_at: now.toISOString(),
    confirmed_by: confirmedBy,
    updated_at: now.toISOString(),
  }).eq("id", order.id);
  return sub;
}

async function createGatewayTransaction(
  settings: PaymentSettings,
  order: Record<string, unknown>,
): Promise<{ paymentUrl: string | null; paymentCode?: string | null; gatewayRef: string }> {
  if (settings.gateway === "midtrans") {
    if (!settings.midtrans_server_key_enc) throw new Error("Server Key Midtrans belum diisi pemilik.");
    const serverKey = await decryptSecret(settings.midtrans_server_key_enc);
    const base = settings.midtrans_is_production
      ? "https://app.midtrans.com"
      : "https://app.sandbox.midtrans.com";
    const res = await fetch(`${base}/snap/v1/transactions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        Authorization: `Basic ${btoa(serverKey + ":")}`,
      },
      body: JSON.stringify({
        transaction_details: { order_id: order.order_code, gross_amount: Number(order.amount_idr) },
        item_details: [{ id: String(order.plan_id ?? "paket"), price: Number(order.amount_idr), quantity: 1, name: `CreatorOS ${order.plan_name}` }],
        customer_details: { email: order.user_email },
      }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || !body.redirect_url) {
      throw new Error(`Midtrans menolak transaksi (${res.status}). Periksa Server Key dan mode sandbox/produksi.`);
    }
    return { paymentUrl: body.redirect_url, gatewayRef: String(body.token ?? "") };
  }
  if (settings.gateway === "xendit") {
    if (!settings.xendit_secret_key_enc) throw new Error("Secret Key Xendit belum diisi pemilik.");
    const secretKey = await decryptSecret(settings.xendit_secret_key_enc);
    const res = await fetch("https://api.xendit.co/v2/invoices", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Basic ${btoa(secretKey + ":")}`,
      },
      body: JSON.stringify({
        external_id: order.order_code,
        amount: Number(order.amount_idr),
        payer_email: order.user_email,
        description: `CreatorOS ${order.plan_name} (${order.duration_days} hari)`,
        currency: "IDR",
      }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || !body.invoice_url) {
      throw new Error(`Xendit menolak invoice (${res.status}). Periksa Secret Key.`);
    }
    return { paymentUrl: body.invoice_url, gatewayRef: String(body.id ?? "") };
  }
  if (settings.gateway === "dana") {
    const missing = [
      !settings.dana_merchant_id && "Merchant ID",
      !settings.dana_client_id && "Client ID (X-PARTNER-ID)",
      !settings.dana_private_key_enc && "private key merchant",
      !settings.dana_public_key_enc && "public key DANA",
    ].filter(Boolean);
    if (missing.length) {
      throw new Error(`Kredensial DANA Enterprise belum lengkap: ${missing.join(", ")} belum diisi pemilik.`);
    }
    const privateKeyPem = await decryptSecret(settings.dana_private_key_enc!);
    const tx = await createDanaOrder({
      isProduction: settings.dana_is_production,
      clientId: settings.dana_client_id,
      privateKeyPem,
      origin: "https://creatoros.biz.id",
      order: {
        // QRIS membatasi partnerReferenceNo maks 25 karakter; order_code kita 19.
        partnerReferenceNo: String(order.order_code),
        merchantId: settings.dana_merchant_id,
        subMerchantId: settings.dana_sub_merchant_id || undefined,
        externalStoreId: settings.dana_external_store_id || undefined,
        amountIdr: Number(order.amount_idr),
        orderTitle: `CreatorOS ${order.plan_name}`,
        payReturnUrl: "https://creatoros.biz.id/beli",
        notificationUrl: "https://creatoros.biz.id/v1.0/debit/notify",
        mcc: settings.dana_mcc || undefined,
        // Sandbox DANA: validUpTo maks 30 menit dari request.
        validUpTo: danaTimestamp(new Date(Date.now() + 30 * 60_000)),
      },
    });
    if (!tx.paymentUrl && !tx.paymentCode) {
      throw new Error("DANA tidak mengembalikan URL pembayaran atau kode QRIS.");
    }
    return { paymentUrl: tx.paymentUrl, paymentCode: tx.paymentCode, gatewayRef: tx.referenceNo };
  }
  throw new Error("Gateway tidak aktif.");
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: getCorsHeaders(req) });
  if (req.method !== "POST") return json(req, { error: "Metode tidak didukung." }, 405);
  const payload = await req.json().catch(() => ({}));
  const action = String(payload.action ?? "");
  const db = svc();

  try {
    // --- Pembeli ---
    if (action === "checkout") {
      const user = await currentUser(req);
      if ("error" in user) return json(req, { error: user.error }, user.status);
      const planId = String(payload.planId ?? "");
      const { data: plan } = await db.from("billing_plans").select("*").eq("id", planId).maybeSingle();
      if (!plan || !plan.is_active) return json(req, { error: "Paket tidak tersedia atau belum diaktifkan pemilik." }, 400);
      if (Number(plan.price_idr) <= 0) return json(req, { error: "Harga paket belum diatur pemilik." }, 400);
      const settings = await loadSettings();
      const orderCode = `COS-${Date.now().toString(36).toUpperCase()}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
      const { data: order, error } = await db.from("billing_orders").insert({
        order_code: orderCode,
        user_id: user.id,
        user_email: user.email,
        plan_id: plan.id,
        plan_name: plan.name,
        duration_days: plan.duration_days,
        amount_idr: plan.price_idr,
        status: "pending_payment",
        payment_method: settings.gateway,
        instructions: settings.gateway === "manual" ? settings.manual_instructions : "",
        buyer_note: String(payload.note ?? "").slice(0, 500),
      }).select().single();
      if (error) return json(req, { error: `Gagal membuat pesanan: ${error.message}` }, 500);

      let paymentUrl: string | null = null;
      let paymentCode: string | null = null;
      let gatewayError: string | null = null;
      if (settings.gateway !== "manual") {
        try {
          const tx = await createGatewayTransaction(settings, order);
          paymentUrl = tx.paymentUrl;
          paymentCode = tx.paymentCode ?? null;
          await db.from("billing_orders").update({
            payment_url: tx.paymentUrl,
            gateway_ref: tx.gatewayRef,
            ...(paymentCode ? { instructions: `Kode pembayaran DANA/QRIS: ${paymentCode}` } : {}),
          }).eq("id", order.id);
        } catch (e) {
          gatewayError = e instanceof Error ? e.message : "Gateway gagal.";
          await db.from("billing_orders").update({ payment_method: "manual", instructions: settings.manual_instructions }).eq("id", order.id);
        }
      }
      return json(req, {
        order: { ...order, payment_url: paymentUrl },
        gateway: settings.gateway,
        paymentUrl,
        paymentCode,
        gatewayError,
        manualInstructions: settings.manual_instructions,
        qrisImageUrl: settings.qris_image_url,
      });
    }

    if (action === "myOrders") {
      const user = await currentUser(req);
      if ("error" in user) return json(req, { error: user.error }, user.status);
      const [{ data: orders }, { data: subs }] = await Promise.all([
        db.from("billing_orders").select("*").eq("user_id", user.id).order("created_at", { ascending: false }).limit(50),
        db.from("billing_subscriptions").select("*").eq("user_id", user.id).order("ends_at", { ascending: false }).limit(10),
      ]);
      return json(req, { orders: orders ?? [], subscriptions: subs ?? [] });
    }

    // --- Pemilik ---
    const user = await currentUser(req);
    if ("error" in user) return json(req, { error: user.error }, user.status);
    if (!(await isOwner(user.email))) {
      return json(req, { error: "Dashboard pembelian hanya untuk pemilik CreatorOS." }, 403);
    }

    if (action === "ownerOverview") {
      const [{ data: plans }, { data: orders }, { data: subs }] = await Promise.all([
        db.from("billing_plans").select("*").order("sort_order"),
        db.from("billing_orders").select("*").order("created_at", { ascending: false }).limit(200),
        db.from("billing_subscriptions").select("*").order("ends_at", { ascending: false }).limit(200),
      ]);
      const paid = (orders ?? []).filter((o) => o.status === "paid");
      const now = Date.now();
      return json(req, {
        plans: plans ?? [],
        orders: orders ?? [],
        subscriptions: subs ?? [],
        settings: publicSettings(await loadSettings()),
        report: {
          totalRevenueIdr: paid.reduce((s, o) => s + Number(o.amount_idr), 0),
          paidOrders: paid.length,
          pendingOrders: (orders ?? []).filter((o) => o.status === "pending_payment").length,
          activeSubscriptions: (subs ?? []).filter((s) => s.status === "active" && new Date(s.ends_at).getTime() > now).length,
        },
      });
    }

    if (action === "savePlan") {
      const p = payload.plan ?? {};
      const row = {
        slug: String(p.slug ?? "").trim().toLowerCase().replace(/[^a-z0-9-]/g, "-"),
        name: String(p.name ?? "").trim(),
        description: String(p.description ?? "").trim(),
        price_idr: Math.max(0, Math.round(Number(p.priceIdr ?? 0))),
        duration_days: Math.max(1, Math.round(Number(p.durationDays ?? 30))),
        features: Array.isArray(p.features) ? p.features.map((f: unknown) => String(f)).filter(Boolean).slice(0, 12) : [],
        is_active: Boolean(p.isActive),
        sort_order: Math.round(Number(p.sortOrder ?? 0)),
        updated_at: new Date().toISOString(),
      };
      if (!row.slug || !row.name) return json(req, { error: "Nama dan slug paket wajib diisi." }, 400);
      if (row.is_active && row.price_idr <= 0) return json(req, { error: "Paket aktif harus punya harga lebih dari 0." }, 400);
      const q = p.id
        ? db.from("billing_plans").update(row).eq("id", p.id).select().single()
        : db.from("billing_plans").insert(row).select().single();
      const { data, error } = await q;
      if (error) return json(req, { error: `Gagal menyimpan paket: ${error.message}` }, 500);
      return json(req, { plan: data });
    }

    if (action === "deletePlan") {
      const { error } = await db.from("billing_plans").delete().eq("id", String(payload.planId ?? ""));
      if (error) return json(req, { error: `Gagal menghapus paket: ${error.message}` }, 500);
      return json(req, { ok: true });
    }

    if (action === "confirmOrder") {
      const { data: order } = await db.from("billing_orders").select("*").eq("id", String(payload.orderId ?? "")).maybeSingle();
      if (!order) return json(req, { error: "Pesanan tidak ditemukan." }, 404);
      if (order.status === "paid") return json(req, { error: "Pesanan ini sudah lunas dan aktif." }, 400);
      const sub = await activateSubscription(order, user.email);
      return json(req, { ok: true, subscription: sub });
    }

    if (action === "cancelOrder") {
      const { error } = await db.from("billing_orders")
        .update({ status: "cancelled", confirmed_by: user.email, updated_at: new Date().toISOString() })
        .eq("id", String(payload.orderId ?? "")).eq("status", "pending_payment");
      if (error) return json(req, { error: error.message }, 500);
      return json(req, { ok: true });
    }

    if (action === "savePaymentSettings") {
      const current = await loadSettings();
      const next: PaymentSettings = {
        ...current,
        gateway: ["manual", "midtrans", "xendit", "dana"].includes(payload.gateway) ? payload.gateway : "manual",
        manual_instructions: String(payload.manualInstructions ?? "").slice(0, 4000),
        qris_image_url: String(payload.qrisImageUrl ?? "").trim().slice(0, 1000),
        midtrans_is_production: Boolean(payload.midtransIsProduction),
        dana_is_production: Boolean(payload.danaIsProduction),
        dana_merchant_id: String(payload.danaMerchantId ?? "").trim().slice(0, 64),
        dana_client_id: String(payload.danaClientId ?? "").trim().slice(0, 128),
        dana_sub_merchant_id: String(payload.danaSubMerchantId ?? "").trim().slice(0, 64),
        dana_external_store_id: String(payload.danaExternalStoreId ?? "").trim().slice(0, 64),
        dana_mcc: String(payload.danaMcc ?? "").trim().slice(0, 8),
      };
      // Kosong = pertahankan yang tersimpan; "-" = hapus.
      const applySecret = async (field: keyof PaymentSettings, value: unknown) => {
        const v = String(value ?? "").trim();
        if (!v) return;
        if (v === "-") { (next as Record<string, unknown>)[field] = undefined; return; }
        (next as Record<string, unknown>)[field] = await encryptSecret(v);
      };
      await applySecret("midtrans_server_key_enc", payload.midtransServerKey);
      await applySecret("xendit_secret_key_enc", payload.xenditSecretKey);
      await applySecret("xendit_callback_token_enc", payload.xenditCallbackToken);
      // Kunci DANA divalidasi formatnya sebelum disimpan terenkripsi.
      const danaPrivateKey = String(payload.danaPrivateKey ?? "").trim();
      if (danaPrivateKey && danaPrivateKey !== "-") await importDanaPrivateKey(danaPrivateKey);
      const danaPublicKey = String(payload.danaPublicKey ?? "").trim();
      if (danaPublicKey && danaPublicKey !== "-") await importDanaPublicKey(danaPublicKey);
      await applySecret("dana_private_key_enc", payload.danaPrivateKey);
      await applySecret("dana_public_key_enc", payload.danaPublicKey);
      if (next.gateway === "midtrans" && !next.midtrans_server_key_enc) {
        return json(req, { error: "Isi Server Key Midtrans dulu sebelum mengaktifkan gateway Midtrans." }, 400);
      }
      if (next.gateway === "xendit" && !next.xendit_secret_key_enc) {
        return json(req, { error: "Isi Secret Key Xendit dulu sebelum mengaktifkan gateway Xendit." }, 400);
      }
      if (next.gateway === "dana") {
        const missing = [
          !next.dana_merchant_id && "Merchant ID",
          !next.dana_client_id && "Client ID (X-PARTNER-ID)",
          !next.dana_private_key_enc && "private key merchant",
          !next.dana_public_key_enc && "public key DANA",
        ].filter(Boolean);
        if (missing.length) {
          return json(req, {
            error: `Lengkapi kredensial DANA Enterprise dulu sebelum mengaktifkannya: ${missing.join(", ")} belum diisi.`,
          }, 400);
        }
      }
      const { error } = await db.from("billing_settings").upsert({
        key: "payment", value: next, updated_at: new Date().toISOString(), updated_by: user.email,
      });
      if (error) return json(req, { error: `Gagal menyimpan pengaturan: ${error.message}` }, 500);
      return json(req, { settings: publicSettings(next) });
    }

    return json(req, { error: "Aksi tidak dikenal." }, 400);
  } catch (e) {
    return json(req, { error: e instanceof Error ? e.message : "Kesalahan server." }, 500);
  }
});
