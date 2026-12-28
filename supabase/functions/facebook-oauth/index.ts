import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { getCorsHeaders } from "../_shared/cors.ts";
import { resolveRedirectUri } from "../_shared/redirect.ts";

// Facebook Page OAuth (Meta Graph API). Profil pribadi TIDAK bisa
// dipublish lewat Graph API; koneksi ini khusus Page yang dikelola user.
// App ID dari Edge Function secret; App Secret dari secret env bila
// ada, kalau tidak dari tabel facebook_app_secret (ditempel admin
// dari HP lewat CreatorOS, service_role only, tidak pernah kembali
// ke browser). Token Page hanya tersimpan server-side.

const GRAPH = "https://graph.facebook.com/v21.0";
// read_insights: Page insights untuk Agen Analitik (Page backup).
// Izin sebenarnya ditentukan configuration Facebook Login for
// Business di app Meta; daftar ini yang harus dicentang di sana,
// lalu hubungkan ulang Facebook supaya token Page memuatnya.
const SCOPES =
  "pages_show_list,pages_read_engagement,pages_manage_posts,pages_manage_metadata,read_insights";
export const REDIRECT_URI =
  "https://creatoros-rio-baru.netlify.app/dashboard/automation/integrations";

function json(req: Request, body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
  });
}

async function appCreds() {
  const id = Deno.env.get("FACEBOOK_APP_ID");
  if (!id) return null;
  const { data } = await svc().from("facebook_app_secret")
    .select("app_secret,login_config_id").eq("id", 1).maybeSingle();
  // Aplikasi tipe Business memakai Facebook Login for Business:
  // auth-url wajib membawa config_id, scope bebas ditolak Meta.
  const configId = Deno.env.get("FACEBOOK_LOGIN_CONFIG_ID") ||
    (data?.login_config_id as string | null) || null;
  const envSecret = Deno.env.get("FACEBOOK_APP_SECRET");
  if (envSecret) return { id, secret: envSecret, source: "env" as const, configId };
  return data?.app_secret
    ? { id, secret: data.app_secret as string, source: "stored" as const, configId }
    : null;
}

async function isSecretAdmin(email: string | null): Promise<boolean> {
  if (!email) return false;
  const { data } = await svc().from("facebook_secret_admins")
    .select("email").eq("email", email.toLowerCase()).maybeSingle();
  return Boolean(data);
}
// Mengikuti origin frontend (VPS atau Netlify lama) selama diizinkan
// ALLOWED_ORIGINS; kedua URI terdaftar di aplikasi Meta.
function redirectUri(req: Request) {
  return resolveRedirectUri(req, "FACEBOOK_REDIRECT_URI", REDIRECT_URI);
}

async function requireUser(req: Request): Promise<{ id: string; email: string | null } | null> {
  const h = req.headers.get("Authorization") ?? "";
  if (!h.startsWith("Bearer ")) return null;
  const token = h.slice(7).trim();
  if (!token) return null;
  const c = createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    Deno.env.get("SUPABASE_ANON_KEY") ?? "",
    { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false } },
  );
  const { data, error } = await c.auth.getUser(token);
  return error || !data.user
    ? null
    : { id: data.user.id, email: data.user.email?.toLowerCase() ?? null };
}

const USER_TOKEN_CONFIG_ID = "2542139512977781";

async function logAttempt(userId: string, stage: string, extra: Record<string, unknown> = {}) {
  try {
    await svc().from("facebook_oauth_attempts").insert({
      user_id: userId, stage,
      config_id: extra.configId ?? null,
      redirect_uri: extra.redirectUri ?? null,
      error_code: extra.errorCode ? String(extra.errorCode).slice(0, 120) : null,
      error_message: extra.errorMessage ? String(extra.errorMessage).slice(0, 500) : null,
      pages_count: typeof extra.pagesCount === "number" ? extra.pagesCount : null,
    });
  } catch { /* diagnostik tidak boleh menggagalkan OAuth */ }
}

function svc() {
  return createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
    { auth: { persistSession: false } },
  );
}

async function graph(path: string, params: Record<string, string>) {
  const res = await fetch(`${GRAPH}${path}?${new URLSearchParams(params)}`);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(body?.error?.message || `Graph API gagal (${res.status})`);
  }
  return body;
}

// --- Profil Page (bio/website/foto/sampul) memakai token Page
// tersimpan server-side; token tidak pernah keluar dari function.
async function graphPost(path: string, params: Record<string, string>) {
  const res = await fetch(`${GRAPH}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(params),
  });
  const body = await res.json().catch(() => ({}));
  const err = body?.error;
  return {
    ok: res.ok && !err,
    status: res.status,
    body: err ? undefined : body,
    error: err
      ? { message: String(err.message ?? ""), code: err.code ?? null,
          subcode: err.error_subcode ?? null, type: err.type ?? null }
      : undefined,
  };
}

function b64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function uploadPublicImage(path: string, b64: string): Promise<string> {
  const { error } = await svc().storage.from("creatoros-assets")
    .upload(path, b64ToBytes(b64), { contentType: "image/jpeg", upsert: true });
  if (error) throw new Error(`Upload gambar gagal: ${error.message}`);
  const { data } = svc().storage.from("creatoros-assets").getPublicUrl(path);
  return data.publicUrl;
}

async function pageConnection(userId: string | null, pageName: string | null) {
  let q = svc().from("facebook_connections")
    .select("user_id,selected_page_id,selected_page_name,page_access_tokens,status");
  q = userId ? q.eq("user_id", userId) : q.eq("selected_page_name", pageName ?? "");
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  const rows = data ?? [];
  if (rows.length !== 1) {
    throw new Error(`Koneksi Page ditemukan ${rows.length}, harus tepat 1.`);
  }
  const conn = rows[0] as any;
  const token = conn.page_access_tokens?.[conn.selected_page_id] as string | undefined;
  if (!conn.selected_page_id || !token) {
    throw new Error("Token Page tersimpan tidak ada untuk Page terpilih.");
  }
  return { conn, pageId: String(conn.selected_page_id), token };
}

async function fetchPageProfile(pageId: string, token: string) {
  const fields = "name,about,description,website,category,category_list,picture{url},cover{source}";
  const res = await fetch(`${GRAPH}/${pageId}?${new URLSearchParams({ fields, access_token: token })}`);
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body?.error) {
    return { ok: false, status: res.status, error: body?.error?.message ?? "GET profil gagal" };
  }
  return { ok: true, status: res.status, profile: body };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: getCorsHeaders(req) });
  }
  try {
    let payload: Record<string, unknown> = {};
    if (req.method === "POST") {
      try { payload = await req.json(); } catch { /* kosong */ }
    }
    const action = String(payload.action || new URL(req.url).searchParams.get("action") || "status");
    // Worker/admin server boleh menjalankan action profil Page dengan
    // service-role key (sesi admin yang sudah dipakai worker); action
    // lain tetap wajib sesi user Rio.
    const bearer = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
    // Gateway (verify_jwt) sudah memverifikasi tanda tangan JWT
    // sebelum function jalan; klaim role service_role di dalamnya
    // boleh dipercaya. Kesamaan persis dengan env juga diterima
    // (format kunci sb_secret_).
    let jwtRole = "";
    try {
      const part = bearer.split(".")[1] ?? "";
      jwtRole = JSON.parse(atob(part.replace(/-/g, "+").replace(/_/g, "/"))).role ?? "";
    } catch { /* bukan JWT */ }
    const isService = Boolean(bearer) &&
      (jwtRole === "service_role" ||
        bearer === (Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "\0"));
    const user = isService ? null : await requireUser(req);
    if (!user && !isService) return json(req, { error: "Unauthorized" }, 401);
    if (isService && !["page-profile", "update-page-profile"].includes(action)) {
      return json(req, { error: "Service role hanya untuk action profil Page." }, 403);
    }
    const userId = user?.id ?? "";
    const creds = await appCreds();

    if (action === "save-config-id") {
      if (!(await isSecretAdmin(user?.email ?? null))) {
        return json(req, {
          error: "Hanya akun Rio yang boleh mengelola konfigurasi Facebook.",
        }, 403);
      }
      const configId = String(payload.configId || "").trim();
      if (!/^\d{5,32}$/.test(configId)) {
        return json(req, {
          error: "Configuration ID tidak valid. Salin angka Configuration ID dari Meta > Facebook Login for Business > Configurations.",
        }, 400);
      }
      const { data: existing } = await svc().from("facebook_app_secret")
        .select("id").eq("id", 1).maybeSingle();
      if (!existing) {
        return json(req, {
          error: "App Secret belum tersimpan. Tempel App Secret dulu, lalu Configuration ID.",
        }, 400);
      }
      const { error } = await svc().from("facebook_app_secret")
        .update({ login_config_id: configId, updated_at: new Date().toISOString(), updated_by: user?.email ?? null })
        .eq("id", 1);
      if (error) throw new Error(error.message);
      return json(req, { saved: true, configIdConfigured: true });
    }

    if (action === "save-secret" || action === "delete-secret") {
      if (!(await isSecretAdmin(user?.email ?? null))) {
        return json(req, {
          error: "Hanya akun Rio yang boleh mengelola App Secret Facebook.",
        }, 403);
      }
      if (action === "delete-secret") {
        const { error } = await svc().from("facebook_app_secret").delete().eq("id", 1);
        if (error) throw new Error(error.message);
        return json(req, { deleted: true, configured: Boolean(await appCreds()) });
      }
      const secret = String(payload.appSecret || "").trim();
      if (!/^[A-Za-z0-9_-]{16,128}$/.test(secret)) {
        return json(req, {
          error: "App Secret tidak valid. Salin persis dari Meta App settings > Basic > Show, tanpa spasi.",
        }, 400);
      }
      const { error } = await svc().from("facebook_app_secret").upsert({
        id: 1, app_secret: secret,
        updated_at: new Date().toISOString(), updated_by: user?.email ?? null,
      }, { onConflict: "id" });
      if (error) throw new Error(error.message);
      // Nilai tidak pernah dikembalikan; hanya status.
      return json(req, { saved: true, configured: Boolean(await appCreds()) });
    }

    if (action === "status") {
      const { data } = await svc().from("facebook_connections")
        .select("fb_user_name,pages,selected_page_id,selected_page_name,scopes,status,connected_at")
        .eq("user_id", userId).maybeSingle();
      const { data: lastAttempt } = await svc().from("facebook_oauth_attempts")
        .select("stage,config_id,error_code,error_message,pages_count,created_at")
        .eq("user_id", userId).order("created_at", { ascending: false }).limit(1).maybeSingle();
      return json(req, {
        lastAttempt: lastAttempt ?? null,
        configured: Boolean(creds),
        appIdConfigured: Boolean(Deno.env.get("FACEBOOK_APP_ID")),
        configIdConfigured: Boolean(creds?.configId),
        secretSource: creds?.source ?? null,
        canManageSecret: await isSecretAdmin(user?.email ?? null),
        redirectUri: redirectUri(req),
        scopes: SCOPES.split(","),
        connection: data ?? null,
      });
    }


    if (action === "page-profile" || action === "update-page-profile") {
      const expectedName = String(payload.pageName || "").trim() || null;
      const { conn, pageId, token } = await pageConnection(
        user?.id ?? null, expectedName);
      if (expectedName && conn.selected_page_name !== expectedName) {
        return json(req, {
          error: `Page terpilih "${conn.selected_page_name}" bukan "${expectedName}". Berhenti.`,
        }, 400);
      }
      if (action === "page-profile") {
        return json(req, {
          pageName: conn.selected_page_name,
          ...(await fetchPageProfile(pageId, token)),
        });
      }
      const steps: Record<string, unknown> = {};
      const bio = String(payload.bio || "").trim();
      const websites = (Array.isArray(payload.websites) ? payload.websites : [])
        .map((w) => String(w).trim()).filter(Boolean);
      if (bio || websites.length) {
        const params: Record<string, string> = { access_token: token };
        if (bio) { params.about = bio; params.description = bio; }
        if (websites.length) params.website = websites.join(" ");
        let r = await graphPost(`/${pageId}`, params);
        steps.info = r;
        if (!r.ok && websites.length > 1) {
          // Website gabungan ditolak: coba satu tautan pertama saja,
          // bio tetap ikut terkirim.
          r = await graphPost(`/${pageId}`, { ...params, website: websites[0] });
          steps.infoRetrySingleWebsite = r;
        }
      }
      const stamp = Date.now();
      if (payload.pictureBase64) {
        try {
          const url = await uploadPublicImage(
            `page-profile/${pageId}-profile-${stamp}.jpg`,
            String(payload.pictureBase64));
          steps.picture = { publicUrl: url,
            ...(await graphPost(`/${pageId}/picture`, { picture: url, access_token: token })) };
        } catch (e) {
          steps.picture = { ok: false, error: e instanceof Error ? e.message : String(e) };
        }
      }
      if (payload.coverBase64) {
        try {
          const url = await uploadPublicImage(
            `page-profile/${pageId}-cover-${stamp}.jpg`,
            String(payload.coverBase64));
          // Jalur /cover ditolak Meta (#3 capability) untuk app ini;
          // unggah foto tak terbit dulu lalu jadikan cover lewat ID foto.
          const photo = await graphPost(`/${pageId}/photos`,
            { url, published: "false", access_token: token });
          const photoId = (photo.body as { id?: string } | undefined)?.id;
          if (photo.ok && photoId) {
            steps.cover = { publicUrl: url, photoId,
              ...(await graphPost(`/${pageId}`,
                { cover: photoId, access_token: token })) };
          } else {
            steps.cover = { publicUrl: url, photo,
              ...(await graphPost(`/${pageId}/cover`,
                { url, no_feed_story: "true", access_token: token })) };
          }
        } catch (e) {
          steps.cover = { ok: false, error: e instanceof Error ? e.message : String(e) };
        }
      }
      return json(req, {
        pageName: conn.selected_page_name, steps,
        verification: await fetchPageProfile(pageId, token),
      });
    }

    if (!creds) {
      return json(req, {
        error: "App Secret Facebook belum tersimpan. Tempel dari kartu Facebook di Pusat Integrasi.",
        configured: false,
        redirectUri: redirectUri(req),
      }, 400);
    }

    if (action === "auth-url") {
      if (!creds.configId) {
        return json(req, {
          error: "Configuration ID Facebook Login for Business belum tersimpan. Buat configuration di Meta lalu tempel ID-nya di kartu Facebook.",
          configured: true,
          configIdConfigured: false,
        }, 400);
      }
      const mode = payload.mode === "user" ? "user" : "system";
      const configId = mode === "user" ? USER_TOKEN_CONFIG_ID : creds.configId;
      const state = `fb_${crypto.randomUUID()}`;
      // Facebook Login for Business: config_id menggantikan scope.
      const params = new URLSearchParams({
        client_id: creds.id,
        config_id: configId,
        redirect_uri: redirectUri(req),
        response_type: "code",
        // Wajib untuk Facebook Login for Business: tanpa ini Meta
        // menolak response_type code dari configuration dan dialog
        // berakhir di "Maaf, ada masalah" setelah user menekan
        // Lanjutkan (terjadi 17 & 18 Des 2026).
        override_default_response_type: "true",
        display: "page",
        state,
      });
      if (mode === "user") {
        // Jalur cadangan dipakai untuk menghubungkan ulang setelah
        // izin baru (pages_manage_metadata) ditambahkan ke
        // configuration. Tanpa rerequest Meta tidak menampilkan
        // dialog izin baru untuk user yang sudah pernah menyetujui
        // dan dialog berakhir di halaman "Kesalahan" generik
        // (terjadi 18 Des 2026 11.45-11.47 WIB, callback tidak
        // pernah sampai). rerequest memaksa dialog izin tampil.
        params.set("auth_type", "rerequest");
      }
      await logAttempt(userId, "auth_url_created", { configId, redirectUri: redirectUri(req) });
      return json(req, {
        authUrl: `https://www.facebook.com/v21.0/dialog/oauth?${params}`,
        state,
      });
    }

    if (action === "callback-error") {
      await logAttempt(userId, "callback_error", {
        configId: creds.configId, redirectUri: redirectUri(req),
        errorCode: payload.errorCode, errorMessage: payload.errorMessage,
      });
      return json(req, { logged: true });
    }

    if (action === "callback") {
      const code = String(payload.code || "");
      await logAttempt(userId, "callback_received", { configId: creds.configId, redirectUri: redirectUri(req) });
      if (!code) return json(req, { error: "Kode OAuth kosong." }, 400);
      const short = await graph("/oauth/access_token", {
        client_id: creds.id, client_secret: creds.secret,
        redirect_uri: redirectUri(req), code,
      });
      // Token user jangka panjang (~60 hari); token Page darinya tidak kedaluwarsa selama izin utuh.
      const long = await graph("/oauth/access_token", {
        grant_type: "fb_exchange_token", client_id: creds.id,
        client_secret: creds.secret, fb_exchange_token: short.access_token,
      });
      const userToken = long.access_token as string;
      // Configuration aset Pages memakai System user access token:
      // /me mengembalikan system user portofolio, bukan profil Rio.
      // Token user biasa tetap wajib akun utama Antonius Prio.
      let me: any = null;
      try {
        me = await graph("/me", { fields: "id,name", access_token: userToken });
      } catch { /* system user kadang tidak punya /me profil */ }
      let isSystemUser = false;
      if (String(me?.name ?? "").trim().toLowerCase() !== "antonius prio") {
        const dbg = await graph("/debug_token", {
          input_token: userToken,
          access_token: `${creds.id}|${creds.secret}`,
        }).catch(() => null);
        const d = dbg?.data ?? {};
        isSystemUser = Boolean(d.is_valid) &&
          String(d.app_id ?? "") === String(creds.id) &&
          /system/i.test(String(d.type ?? ""));
        if (!isSystemUser) {
          await logAttempt(userId, "wrong_account", { configId: creds.configId, errorMessage: me?.name ?? "akun lain" });
          return json(req, {
            error: `Akun Facebook yang login adalah ${me?.name ?? "akun lain"}, bukan akun utama Antonius Prio. Keluar dari akun itu, login sebagai Antonius Prio, lalu hubungkan lagi. Koneksi tidak disimpan.`,
          }, 400);
        }
        me = { id: d.user_id ?? me?.id ?? "system-user", name: "Antonius Prio" };
      }
      let rows: any[] = [];
      try {
        const accounts = await graph("/me/accounts", {
          fields: "id,name,access_token,tasks", access_token: userToken, limit: "100",
        });
        rows = (accounts.data ?? []) as any[];
      } catch { /* system user: Page diambil dari granular_scopes di bawah */ }
      const pages = rows.map((p) => ({ id: p.id, name: p.name }));
      const pageTokens: Record<string, string> = {};
      for (const p of rows) if (p.access_token) pageTokens[p.id] = p.access_token;
      // Token Facebook Login for Business berbasis aset: Page yang
      // dipilih user kadang tidak muncul di /me/accounts. Ambil dari
      // granular_scopes debug_token lalu minta token Page-nya.
      if (pages.length === 0) {
        try {
          const dbg = await graph("/debug_token", {
            input_token: userToken,
            access_token: `${creds.id}|${creds.secret}`,
          });
          const granular = (dbg?.data?.granular_scopes ?? []) as any[];
          const targetIds = new Set<string>();
          for (const g of granular) {
            for (const t of (g.target_ids ?? [])) targetIds.add(String(t));
          }
          for (const pageId of targetIds) {
            try {
              const page = await graph(`/${pageId}`, {
                fields: "id,name,access_token", access_token: userToken,
              });
              if (page?.id && page?.access_token) {
                pages.push({ id: page.id, name: page.name ?? page.id });
                pageTokens[page.id] = page.access_token;
              }
            } catch { /* bukan Page / tidak bisa diakses */ }
          }
        } catch { /* debug_token gagal; pages tetap kosong, dilaporkan jujur */ }
      }
      const expires = long.expires_in
        ? new Date(Date.now() + Number(long.expires_in) * 1000).toISOString()
        : null;
      const { error } = await svc().from("facebook_connections").upsert({
        user_id: userId,
        fb_user_id: me.id,
        fb_user_name: me.name,
        pages,
        selected_page_id: pages[0]?.id ?? null,
        selected_page_name: pages[0]?.name ?? null,
        scopes: SCOPES,
        status: "connected",
        user_access_token: userToken,
        page_access_tokens: pageTokens,
        token_expires_at: expires,
        connected_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      }, { onConflict: "user_id" });
      if (error) throw new Error(error.message);
      await logAttempt(userId, pages.length ? "saved" : "saved_no_pages", { configId: creds.configId, pagesCount: pages.length });
      return json(req, { connected: true, fbUserName: me.name, pages });
    }

    if (action === "select-page") {
      const pageId = String(payload.pageId || "");
      const { data } = await svc().from("facebook_connections")
        .select("pages").eq("user_id", userId).maybeSingle();
      const page = (data?.pages ?? []).find((p: any) => p.id === pageId);
      if (!page) return json(req, { error: "Page tidak ada di daftar koneksi." }, 400);
      const { error } = await svc().from("facebook_connections")
        .update({ selected_page_id: page.id, selected_page_name: page.name, updated_at: new Date().toISOString() })
        .eq("user_id", userId);
      if (error) throw new Error(error.message);
      return json(req, { selected: page });
    }

    if (action === "disconnect") {
      const { error } = await svc().from("facebook_connections").delete().eq("user_id", userId);
      if (error) throw new Error(error.message);
      return json(req, { disconnected: true });
    }

    return json(req, { error: `Action tidak dikenal: ${action}` }, 400);
  } catch (e) {
    return json(req, { error: e instanceof Error ? e.message : "Kesalahan server." }, 500);
  }
});
