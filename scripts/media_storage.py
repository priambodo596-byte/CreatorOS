#!/usr/bin/env python3
"""Klien storage media VPS untuk worker CreatorOS.

Env (hanya di server, tidak pernah ke browser):
  MEDIA_STORAGE_URL     internal, mis. http://creatoros-media-storage:8787
  MEDIA_PUBLIC_URL      publik, mis. https://creatoros.biz.id
  MEDIA_STORAGE_SECRET  rahasia HMAC + Bearer

Bila env tidak lengkap, configured() False dan pemanggil memakai jalur
lama Supabase Storage (file lama tetap terbaca sebagai fallback).
URL hasil upload bertanda tangan HMAC, berlaku 1 tahun, bisa diputar
di Approval/Pipeline dan diambil TikTok/YouTube tanpa egress Supabase.
"""
import hashlib
import hmac
import os
import time
import urllib.error
import urllib.request

INTERNAL = (os.environ.get("MEDIA_STORAGE_URL") or "").rstrip("/")
PUBLIC = (os.environ.get("MEDIA_PUBLIC_URL")
          or "https://creatoros.biz.id").rstrip("/")
SECRET = os.environ.get("MEDIA_STORAGE_SECRET") or ""


def configured():
    return bool(INTERNAL and SECRET)


def signed_url(bucket, path, ttl=365 * 86400, method="GET"):
    exp = int(time.time()) + ttl
    msg = f"{method}\n{bucket}/{path}\n{exp}".encode()
    sig = hmac.new(SECRET.encode(), msg, hashlib.sha256).hexdigest()
    return f"{PUBLIC}/media/files/{bucket}/{path}?exp={exp}&sig={sig}"


def _request(method, bucket, path, raw=None, content_type=None, timeout=600):
    req = urllib.request.Request(
        f"{INTERNAL}/media/files/{bucket}/{path}", data=raw, method=method)
    req.add_header("Authorization", f"Bearer {SECRET}")
    if content_type:
        req.add_header("Content-Type", content_type)
    with urllib.request.urlopen(req, timeout=timeout) as res:
        return res.status, res.read()


def upload(bucket, path, raw, content_type="application/octet-stream"):
    """Upload ke VPS, verifikasi ukuran, kembalikan URL bertanda tangan."""
    _request("PUT", bucket, path, raw=raw, content_type=content_type)
    _status, body = _request("GET", bucket, path)
    if len(body) != len(raw):
        raise RuntimeError(
            f"Verifikasi storage VPS gagal: {bucket}/{path} "
            f"{len(body)} byte != {len(raw)} byte")
    return signed_url(bucket, path)


def download(bucket, path):
    """Ambil file dari VPS; None bila tidak ada/belum terkonfigurasi."""
    if not configured():
        return None
    try:
        _status, body = _request("GET", bucket, path)
        return body
    except urllib.error.HTTPError as exc:
        if exc.code == 404:
            return None
        raise


def delete(bucket, path):
    if configured():
        _request("DELETE", bucket, path)
