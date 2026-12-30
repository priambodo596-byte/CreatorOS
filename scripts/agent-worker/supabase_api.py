#!/usr/bin/env python3
"""Klien Supabase untuk worker agen CreatorOS yang jalan di VPS Rio.

Pola sama seperti ai_studio_jobs.py milik connector Muse (api() mengembalikan
(status, body-terparse)), tetapi kredensial dibaca dari environment, bukan
surrogate Secure Vault, supaya bisa jalan di server tanpa Muse:

  SUPABASE_URL               https://<project-ref>.supabase.co
  SUPABASE_SERVICE_ROLE_KEY  kunci service-role (melewati RLS, RAHASIA)
  SUPABASE_ANON_KEY          kunci anon publik (untuk header apikey)

Nilai kunci tidak pernah dicetak atau dimasukkan ke pesan error.
"""
import json
import os
import urllib.error
import urllib.request
from urllib.parse import urlparse

SUPABASE_URL = (
    os.environ.get("SUPABASE_URL")
    or os.environ.get("NEXT_PUBLIC_SUPABASE_URL")
    or ""
).rstrip("/")
SERVICE_ROLE_KEY = os.environ.get("SUPABASE_SERVICE_ROLE_KEY") or ""
ANON_KEY = (
    os.environ.get("SUPABASE_ANON_KEY")
    or os.environ.get("NEXT_PUBLIC_SUPABASE_ANON_KEY")
    or ""
)

# Kompatibilitas dengan modul ai_studio_jobs connector Muse, supaya
# pipeline-worker.py / pipeline-render.py bisa memakai modul ini sebagai
# pengganti langsung (queue.HOST, queue.BASE, queue.api).
HOST = urlparse(SUPABASE_URL).netloc
BASE = f"{SUPABASE_URL}/rest/v1/ai_studio_jobs"


def has_env():
    """True bila kredensial env lengkap untuk jalan tanpa connector Muse."""
    return bool(SUPABASE_URL and SERVICE_ROLE_KEY)


class ApiError(RuntimeError):
    def __init__(self, status, body):
        self.status = status
        self.body = (body or "")[:400]
        super().__init__(f"HTTP {status}: {self.body}")


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        raise RuntimeError("redirect ditolak, periksa endpoint")


def _request(method, url, data=None, content_type=None, prefer=None,
             upsert=False, timeout=60):
    if not has_env():
        raise RuntimeError(
            "SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY belum ada di environment")
    req = urllib.request.Request(url, data=data, method=method)
    req.add_header("apikey", ANON_KEY or SERVICE_ROLE_KEY)
    req.add_header("Authorization", f"Bearer {SERVICE_ROLE_KEY}")
    req.add_header("Accept", "application/json")
    req.add_header("User-Agent", "creatoros-agent-worker")
    if data is not None:
        req.add_header("Content-Type", content_type or "application/json")
    if prefer:
        req.add_header("Prefer", prefer)
    if upsert:
        req.add_header("x-upsert", "true")
    try:
        with urllib.request.build_opener(_NoRedirect()).open(
                req, timeout=timeout) as resp:
            return resp.status, resp.read()
    except urllib.error.HTTPError as e:
        raise ApiError(e.code, e.read().decode("utf-8", "replace")) from None


def api(method, url, payload=None, prefer=None, timeout=60):
    """Panggilan PostgREST/JSON: kembalikan (status, body terparse|None)."""
    data = json.dumps(payload).encode() if payload is not None else None
    status, body = _request(method, url, data=data, prefer=prefer,
                            timeout=timeout)
    if not body:
        return status, None
    try:
        return status, json.loads(body)
    except ValueError:
        return status, body.decode("utf-8", "replace")


def request_raw(method, url, raw=None, content_type=None, upsert=False,
                prefer=None, timeout=300):
    """Panggilan mentah (upload/download Storage): (status, bytes).

    Hybrid storage: objek Storage dibaca/ditulis ke VPS Rio dulu
    (media_storage), Supabase hanya fallback file lama. Ini memotong
    egress Supabase dari render/preview/clipper/unduhan worker.
    """
    marker = "/storage/v1/object/"
    if marker in url:
        import sys
        sys.path.insert(0, os.path.dirname(
            os.path.dirname(os.path.abspath(__file__))))
        import media_storage
        if media_storage.configured():
            rest = url.split(marker, 1)[1].split("?")[0]
            bucket, _, path = rest.partition("/")
            if bucket and path:
                if method == "GET":
                    body = media_storage.download(bucket, path)
                    if body is not None:
                        return 200, body
                elif method == "POST" and raw is not None:
                    media_storage.upload(
                        bucket, path, raw,
                        content_type or "application/octet-stream")
                    return 200, b"{}"
                elif method == "DELETE":
                    media_storage.delete(bucket, path)
                    return 200, b"{}"
    return _request(method, url, data=raw, content_type=content_type,
                    prefer=prefer, upsert=upsert, timeout=timeout)


def function_post(slug, payload, timeout=120):
    """POST Edge Function dengan auth service-role: (status, body)."""
    return api("POST", f"{SUPABASE_URL}/functions/v1/{slug}", payload,
               timeout=timeout)
