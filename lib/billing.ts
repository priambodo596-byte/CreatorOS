import { supabase, supabaseAnonKey, supabaseUrl } from "@/lib/supabase-client";

// Pembelian paket CreatorOS.
// - Daftar paket aktif dibaca publik (RLS billing_plans).
// - Checkout, pesanan saya, dan kontrol pemilik lewat Edge
//   Function billing; harga selalu dari database server.

export interface BillingPlan {
  id: string;
  slug: string;
  name: string;
  description: string;
  price_idr: number;
  duration_days: number;
  features: string[];
  is_active: boolean;
  sort_order: number;
}

export interface BillingOrder {
  id: string;
  order_code: string;
  user_id: string;
  user_email: string;
  plan_id: string | null;
  plan_name: string;
  duration_days: number;
  amount_idr: number;
  status: "pending_payment" | "paid" | "cancelled" | "expired" | "refunded";
  payment_method: "manual" | "midtrans" | "xendit" | "dana";
  payment_url: string | null;
  instructions: string;
  buyer_note: string;
  confirmed_by: string | null;
  paid_at: string | null;
  created_at: string;
}

export interface BillingSubscription {
  id: string;
  user_id: string;
  user_email: string;
  plan_name: string;
  order_id: string | null;
  status: "active" | "expired" | "cancelled";
  starts_at: string;
  ends_at: string;
}

export interface PaymentSettingsView {
  gateway: "manual" | "midtrans" | "xendit" | "dana";
  manualInstructions: string;
  qrisImageUrl: string;
  midtransIsProduction: boolean;
  midtransConfigured: boolean;
  xenditConfigured: boolean;
  xenditCallbackConfigured: boolean;
  danaIsProduction: boolean;
  danaMerchantId: string;
  danaClientId: string;
  danaSubMerchantId: string;
  danaExternalStoreId: string;
  danaMcc: string;
  danaPrivateKeyConfigured: boolean;
  danaPublicKeyConfigured: boolean;
}

export interface OwnerBillingOverview {
  plans: BillingPlan[];
  orders: BillingOrder[];
  subscriptions: BillingSubscription[];
  settings: PaymentSettingsView;
  report: {
    totalRevenueIdr: number;
    paidOrders: number;
    pendingOrders: number;
    activeSubscriptions: number;
  };
}

export function formatIdr(amount: number): string {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(amount);
}

export async function listActivePlans(): Promise<BillingPlan[]> {
  const { data, error } = await supabase
    .from("billing_plans")
    .select("*")
    .eq("is_active", true)
    .order("sort_order");
  if (error) throw new Error("Daftar paket gagal dimuat. Coba lagi sebentar.");
  return (data ?? []) as BillingPlan[];
}

async function call<T>(payload: Record<string, unknown>): Promise<T> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error("Masuk atau buat akun dulu untuk membeli.");
  const res = await fetch(`${supabaseUrl}/functions/v1/billing`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: supabaseAnonKey,
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `Permintaan gagal (${res.status}).`);
  return body as T;
}

export interface CheckoutResult {
  order: BillingOrder;
  gateway: "manual" | "midtrans" | "xendit" | "dana";
  paymentUrl: string | null;
  paymentCode: string | null;
  gatewayError: string | null;
  manualInstructions: string;
  qrisImageUrl: string;
}

export function checkout(planId: string, note = ""): Promise<CheckoutResult> {
  return call({ action: "checkout", planId, note });
}

export function myOrders(): Promise<{
  orders: BillingOrder[];
  subscriptions: BillingSubscription[];
}> {
  return call({ action: "myOrders" });
}

export function ownerBillingOverview(): Promise<OwnerBillingOverview> {
  return call({ action: "ownerOverview" });
}

export function savePlan(plan: {
  id?: string;
  slug: string;
  name: string;
  description: string;
  priceIdr: number;
  durationDays: number;
  features: string[];
  isActive: boolean;
  sortOrder: number;
}): Promise<{ plan: BillingPlan }> {
  return call({ action: "savePlan", plan });
}

export function deletePlan(planId: string): Promise<{ ok: boolean }> {
  return call({ action: "deletePlan", planId });
}

export function confirmOrder(orderId: string): Promise<{ ok: boolean }> {
  return call({ action: "confirmOrder", orderId });
}

export function cancelOrder(orderId: string): Promise<{ ok: boolean }> {
  return call({ action: "cancelOrder", orderId });
}

export function savePaymentSettings(input: {
  gateway: "manual" | "midtrans" | "xendit" | "dana";
  manualInstructions: string;
  qrisImageUrl: string;
  midtransIsProduction: boolean;
  midtransServerKey?: string;
  xenditSecretKey?: string;
  xenditCallbackToken?: string;
  danaIsProduction: boolean;
  danaMerchantId: string;
  danaClientId: string;
  danaSubMerchantId: string;
  danaExternalStoreId: string;
  danaMcc: string;
  danaPrivateKey?: string;
  danaPublicKey?: string;
}): Promise<{ settings: PaymentSettingsView }> {
  return call({ action: "savePaymentSettings", ...input });
}
