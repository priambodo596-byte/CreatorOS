import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

// Webhook pembayaran Midtrans/Xendit (verify_jwt=false, dipanggil
// gateway). Keaslian diperiksa dari signature Midtrans
// SHA512(order_id+status_code+gross_amount+server_key) atau header
// x-callback-token Xendit, dibandingkan dengan kredensial terenkripsi
// yang diisi pemilik di dashboard. Lunas = pesanan paid + langganan
// pembeli aktif otomatis.

function svc() {
  return createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
    { auth: { persistSession: false } },
  );
}

function b64decode(s: string): Uint8Array {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
async function decryptSecret(enc: { ciphertext: string; iv: string }): Promise<string> {
  const raw = Deno.env.get("EMAIL_SETTINGS_ENCRYPTION_KEY") ?? "";
  const key = await crypto.subtle.importKey(
    "raw", b64decode(raw.trim()) as BufferSource, { name: "AES-GCM" }, false, ["decrypt"],
  );
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: b64decode(enc.iv) as BufferSource },
    key,
    b64decode(enc.ciphertext) as BufferSource,
  );
  return new TextDecoder().decode(plain);
}

async function loadSettings() {
  const { data } = await svc().from("billing_settings").select("value").eq("key", "payment").maybeSingle();
  return (data?.value ?? {}) as Record<string, unknown>;
}

async function markPaid(orderCode: string, source: string): Promise<boolean> {
  const db = svc();
  const { data: order } = await db.from("billing_orders").select("*").eq("order_code", orderCode).maybeSingle();
  if (!order || order.status === "paid") return Boolean(order);
  const now = new Date();
  const { data: current } = await db.from("billing_subscriptions")
    .select("ends_at").eq("user_id", order.user_id).eq("status", "active")
    .gt("ends_at", now.toISOString()).order("ends_at", { ascending: false })
    .limit(1).maybeSingle();
  const starts = current ? new Date(current.ends_at) : now;
  const ends = new Date(starts.getTime() + Number(order.duration_days) * 86400_000);
  const { error } = await db.from("billing_subscriptions").insert({
    user_id: order.user_id, user_email: order.user_email, plan_id: order.plan_id,
    plan_name: order.plan_name, order_id: order.id, status: "active",
    starts_at: starts.toISOString(), ends_at: ends.toISOString(),
  });
  if (error) return false;
  await db.from("billing_orders").update({
    status: "paid", paid_at: now.toISOString(), confirmed_by: source,
    updated_at: now.toISOString(),
  }).eq("id", order.id);
  return true;
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return new Response("method", { status: 405 });
  const body = await req.json().catch(() => ({}));
  const settings = await loadSettings();

  // Midtrans: ada signature_key + transaction_status.
  if (body.signature_key && body.order_id) {
    const enc = settings.midtrans_server_key_enc as { ciphertext: string; iv: string } | undefined;
    if (!enc) return new Response("gateway belum diatur", { status: 400 });
    const serverKey = await decryptSecret(enc);
    const raw = `${body.order_id}${body.status_code}${body.gross_amount}${serverKey}`;
    const digest = await crypto.subtle.digest("SHA-512", new TextEncoder().encode(raw));
    const hex = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
    if (hex !== String(body.signature_key).toLowerCase()) {
      return new Response("signature tidak valid", { status: 403 });
    }
    const ok = body.transaction_status === "settlement" ||
      (body.transaction_status === "capture" && body.fraud_status === "accept");
    if (ok) await markPaid(String(body.order_id), "webhook-midtrans");
    return Response.json({ ok: true });
  }

  // Xendit invoice callback: header x-callback-token + external_id.
  if (body.external_id) {
    const enc = settings.xendit_callback_token_enc as { ciphertext: string; iv: string } | undefined;
    if (!enc) return new Response("callback token belum diatur", { status: 400 });
    const expected = await decryptSecret(enc);
    if (req.headers.get("x-callback-token") !== expected) {
      return new Response("token tidak valid", { status: 403 });
    }
    if (body.status === "PAID" || body.status === "SETTLED") {
      await markPaid(String(body.external_id), "webhook-xendit");
    }
    return Response.json({ ok: true });
  }

  return new Response("payload tidak dikenal", { status: 400 });
});
