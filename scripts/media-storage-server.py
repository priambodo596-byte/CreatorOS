#!/usr/bin/env python3
"""Storage media CreatorOS di VPS Rio (hybrid: Supabase = DB + login saja).

File besar (render MP4, preview, klip, thumbnail) disimpan di disk VPS
sendiri supaya tidak menghabiskan egress Supabase Free. Akses:

  PUT    /media/files/<bucket>/<path>   Bearer MEDIA_STORAGE_SECRET
                                        (worker) atau URL bertanda tangan
  GET    /media/files/<bucket>/<path>?exp=<unix>&sig=<hmac-sha256>
  HEAD   sama seperti GET (tanpa body), Range didukung untuk preview
  DELETE /media/files/<bucket>/<path>   Bearer
  GET    /media/health                  publik, tanpa rahasia
  GET    /media/usage                   Bearer: byte terpakai + kuota

Tanda tangan: HMAC-SHA256(secret, "<METHOD>\\n<bucket>/<path>\\n<exp>").
Secret hanya ada di environment server, tidak pernah dikirim ke browser.

Batas agar disk VPS (28 GB, berbagi CreatorOS/mail/Nexus) tidak penuh:
kuota media default 8 GiB, file maks 512 MiB, tolak tulis bila sisa disk
< 3 GiB (HTTP 507 pesan Bahasa Indonesia). Retensi: file di path
mengandung "/preview/" atau "/tmp/" lebih dari 14 hari dihapus otomatis
harian; file lain tidak pernah dihapus otomatis.
"""
import hashlib
import hmac
import json
import mimetypes
import os
import re
import shutil
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, unquote, urlparse

ROOT = os.environ.get("MEDIA_ROOT", "/data/media")
SECRET = os.environ.get("MEDIA_STORAGE_SECRET", "")
PORT = int(os.environ.get("MEDIA_PORT", "8787"))
QUOTA = int(os.environ.get("MEDIA_QUOTA_BYTES", str(8 * 1024**3)))
MAX_FILE = int(os.environ.get("MEDIA_MAX_FILE_BYTES", str(512 * 1024**2)))
MIN_FREE = int(os.environ.get("MEDIA_MIN_FREE_BYTES", str(3 * 1024**3)))
BUCKETS = {"clips", "videos", "assets", "creatoros-assets", "avatars"}
SAFE = re.compile(r"^[A-Za-z0-9._\-/]+$")


def sign(method, bucket, path, exp):
    msg = f"{method}\n{bucket}/{path}\n{exp}".encode()
    return hmac.new(SECRET.encode(), msg, hashlib.sha256).hexdigest()


def usage_bytes():
    total = 0
    for dirpath, _dirs, files in os.walk(ROOT):
        for name in files:
            if name.endswith(".meta.json"):
                continue
            try:
                total += os.path.getsize(os.path.join(dirpath, name))
            except OSError:
                pass
    return total


def prune():
    cutoff = time.time() - 14 * 86400
    removed = 0
    for dirpath, _dirs, files in os.walk(ROOT):
        for name in files:
            full = os.path.join(dirpath, name)
            rel = os.path.relpath(full, ROOT).replace(os.sep, "/")
            if ("/preview" in rel or "/tmp/" in rel) and \
                    os.path.getmtime(full) < cutoff:
                try:
                    os.unlink(full)
                    removed += 1
                except OSError:
                    pass
    if removed:
        print(f"retensi: {removed} file preview/tmp lama dihapus", flush=True)


def prune_loop():
    while True:
        try:
            prune()
        except Exception as exc:  # noqa: BLE001
            print(f"retensi gagal: {exc}", flush=True)
        time.sleep(86400)


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *args):
        print(f"{self.command} {self.path.split('?')[0]} "
              f"{fmt % args}", flush=True)

    def _send_json(self, code, payload):
        body = json.dumps(payload).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def _parse(self):
        parsed = urlparse(self.path)
        parts = [unquote(p) for p in parsed.path.split("/") if p]
        query = parse_qs(parsed.query)
        return parts, query

    def _target(self, parts):
        # /media/files/<bucket>/<path...>
        if len(parts) < 4 or parts[0] != "media" or parts[1] != "files":
            return None, None, None
        bucket, path = parts[2], "/".join(parts[3:])
        if bucket not in BUCKETS or not SAFE.match(path) or ".." in path:
            return None, None, None
        full = os.path.normpath(os.path.join(ROOT, bucket, path))
        if not full.startswith(os.path.normpath(os.path.join(ROOT, bucket))):
            return None, None, None
        return bucket, path, full

    def _bearer_ok(self):
        auth = self.headers.get("Authorization", "")
        return bool(SECRET) and hmac.compare_digest(
            auth, f"Bearer {SECRET}")

    def _signed_ok(self, method, bucket, path, query):
        try:
            exp = int(query.get("exp", ["0"])[0])
        except ValueError:
            return False
        sig = query.get("sig", [""])[0]
        return exp > time.time() and hmac.compare_digest(
            sig, sign(method, bucket, path, exp))

    def do_GET(self):
        parts, query = self._parse()
        if parts == ["media", "health"]:
            return self._send_json(200, {"ok": True, "service": "media"})
        if parts == ["media", "usage"]:
            if not self._bearer_ok():
                return self._send_json(401, {"error": "tidak berizin"})
            free = shutil.disk_usage(ROOT).free
            return self._send_json(200, {
                "used_bytes": usage_bytes(), "quota_bytes": QUOTA,
                "disk_free_bytes": free})
        bucket, path, full = self._target(parts)
        if not full:
            return self._send_json(404, {"error": "tidak ditemukan"})
        if not (self._bearer_ok() or
                self._signed_ok("GET", bucket, path, query)):
            return self._send_json(
                403, {"error": "tautan kedaluwarsa atau tidak valid"})
        if not os.path.isfile(full):
            return self._send_json(404, {"error": "file tidak ditemukan"})
        size = os.path.getsize(full)
        ctype = mimetypes.guess_type(full)[0] or "application/octet-stream"
        try:
            with open(full + ".meta.json") as fh:
                ctype = json.load(fh).get("content_type") or ctype
        except (OSError, ValueError):
            pass
        start, end, code = 0, size - 1, 200
        range_header = self.headers.get("Range", "")
        match = re.match(r"bytes=(\d*)-(\d*)$", range_header)
        if match and (match.group(1) or match.group(2)):
            if match.group(1):
                start = int(match.group(1))
            if match.group(2):
                end = min(int(match.group(2)), size - 1)
            if start > end or start >= size:
                self.send_response(416)
                self.send_header("Content-Range", f"bytes */{size}")
                self.send_header("Content-Length", "0")
                self.end_headers()
                return
            code = 206
        length = end - start + 1
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(length))
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Cache-Control", "private, max-age=3600")
        if code == 206:
            self.send_header("Content-Range",
                             f"bytes {start}-{end}/{size}")
        self.end_headers()
        if self.command == "HEAD":
            return
        with open(full, "rb") as fh:
            fh.seek(start)
            remaining = length
            while remaining > 0:
                chunk = fh.read(min(256 * 1024, remaining))
                if not chunk:
                    break
                self.wfile.write(chunk)
                remaining -= len(chunk)

    do_HEAD = do_GET

    def do_PUT(self):
        parts, query = self._parse()
        bucket, path, full = self._target(parts)
        if not full:
            return self._send_json(404, {"error": "tujuan tidak valid"})
        if not (self._bearer_ok() or
                self._signed_ok("PUT", bucket, path, query)):
            return self._send_json(401, {"error": "tidak berizin"})
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            length = 0
        if length <= 0:
            return self._send_json(400, {"error": "file kosong"})
        if length > MAX_FILE:
            return self._send_json(413, {
                "error": f"File terlalu besar (maks {MAX_FILE // 1024**2} MB) "
                         "untuk storage VPS."})
        existing = os.path.getsize(full) if os.path.isfile(full) else 0
        if usage_bytes() - existing + length > QUOTA:
            return self._send_json(507, {
                "error": "Storage video VPS penuh (kuota "
                         f"{QUOTA // 1024**3} GB tercapai). Hapus video lama "
                         "di Asset Library atau naikkan kuota/disk VPS."})
        if shutil.disk_usage(ROOT).free - length < MIN_FREE:
            return self._send_json(507, {
                "error": "Disk VPS hampir penuh, upload ditolak agar "
                         "CreatorOS/email tetap jalan."})
        os.makedirs(os.path.dirname(full), exist_ok=True)
        tmp = full + f".upload-{os.getpid()}-{threading.get_ident()}"
        written = 0
        with open(tmp, "wb") as fh:
            remaining = length
            while remaining > 0:
                chunk = self.rfile.read(min(256 * 1024, remaining))
                if not chunk:
                    break
                fh.write(chunk)
                written += len(chunk)
                remaining -= len(chunk)
        if written != length:
            os.unlink(tmp)
            return self._send_json(400, {"error": "upload terputus"})
        os.replace(tmp, full)
        with open(full + ".meta.json", "w") as fh:
            json.dump({"content_type": self.headers.get(
                "Content-Type", "application/octet-stream")}, fh)
        return self._send_json(200, {"ok": True, "size": written,
                                     "bucket": bucket, "path": path})

    def do_DELETE(self):
        parts, _query = self._parse()
        _bucket, _path, full = self._target(parts)
        if not full:
            return self._send_json(404, {"error": "tidak ditemukan"})
        if not self._bearer_ok():
            return self._send_json(401, {"error": "tidak berizin"})
        for candidate in (full, full + ".meta.json"):
            try:
                os.unlink(candidate)
            except OSError:
                pass
        return self._send_json(200, {"ok": True})


if __name__ == "__main__":
    if not SECRET:
        raise SystemExit("MEDIA_STORAGE_SECRET wajib diisi")
    os.makedirs(ROOT, exist_ok=True)
    threading.Thread(target=prune_loop, daemon=True).start()
    print(f"media storage di :{PORT}, root {ROOT}, kuota {QUOTA}", flush=True)
    ThreadingHTTPServer(("0.0.0.0", PORT), Handler).serve_forever()
