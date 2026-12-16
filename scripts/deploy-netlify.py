#!/usr/bin/env python3
"""Deploy CreatorOS ke Netlify sebagai zip statis (jalur yang dipakai
sejak 16 Des 2026, sekarang terdokumentasi).

Kenapa zip statis: semua halaman CreatorOS prerender statis (data diambil
client-side dari Supabase), jadi tidak butuh runtime Next.js/plugin.
Susunan zip yang direproduksi dari bundle live:

  index.html, dashboard/**.html, auth/**.html, ...   <- .next/server/app/**/*.html
  **.rsc                                             <- payload RSC di sebelahnya
  404.html                                           <- .next/server/app/_not-found.html
  _next/static/**                                    <- .next/static/**
  <file public>                                      <- public/**
  _headers                                           <- header keamanan dari netlify.toml

Deploy memakai helper konektor custom.netlify (kredensial dipegang
konektor, tidak pernah lewat skrip ini):

  python3 scripts/deploy-netlify.py [--skip-build] [--verify-string TEKS]

Skrip menjalankan `npm run build`, merakit zip di /tmp, deploy-zip,
poll deploy-status sampai ready, lalu verifikasi HTTP 200 halaman
editor + (bila diminta) string fitur ada di bundle JS live.
"""
import argparse
import json
import os
import re
import subprocess
import sys
import time
import urllib.request
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SITE_ID = os.environ.get("CREATOROS_NETLIFY_SITE", "c75da70c-ce88-400b-811d-cdafcdd8db9e")
SITE_URL = os.environ.get("CREATOROS_SITE_URL", "https://creatoros-rio.netlify.app")
HELPER = os.path.expanduser(
    os.environ.get(
        "NETLIFY_HELPER",
        "~/workspace/custom-connectors/custom.netlify/bin/netlify.py",
    )
)


def run(cmd, **kw):
    print("+", " ".join(cmd), flush=True)
    return subprocess.run(cmd, check=True, **kw)


def headers_file():
    """_headers dari blok [headers.values] netlify.toml (jaga sinkron)."""
    toml = open(os.path.join(ROOT, "netlify.toml")).read()
    block = toml.split("[headers.values]", 1)[1]
    lines = ["/*"]
    for line in block.splitlines():
        m = re.match(r'^([A-Za-z-]+)\s*=\s*"(.*)"\s*$', line.strip())
        if m:
            lines.append(f"  {m.group(1)}: {m.group(2)}")
    return "\n".join(lines) + "\n"


def assemble(zip_path):
    app_dir = os.path.join(ROOT, ".next", "server", "app")
    static_dir = os.path.join(ROOT, ".next", "static")
    public_dir = os.path.join(ROOT, "public")
    if not os.path.isdir(app_dir) or not os.path.isdir(static_dir):
        raise SystemExit("Hasil build tidak ditemukan; jalankan tanpa --skip-build.")
    count = 0
    with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED) as z:
        for base, prefix, exts in (
            (app_dir, "", (".html", ".rsc")),
            (static_dir, "_next/static", None),
            (public_dir, "", None),
        ):
            for dirpath, _dirs, files in os.walk(base):
                for name in files:
                    if exts and not name.endswith(exts):
                        continue
                    full = os.path.join(dirpath, name)
                    arc = os.path.relpath(full, base)
                    if prefix:
                        arc = os.path.join(prefix, arc)
                    z.write(full, arc)
                    count += 1
        not_found = os.path.join(app_dir, "_not-found.html")
        if os.path.exists(not_found):
            z.write(not_found, "404.html")
            count += 1
        z.writestr("_headers", headers_file())
        count += 1
    print(f"zip: {zip_path} ({count} file, {os.path.getsize(zip_path) / 1e6:.1f} MB)")


def helper_json(*args):
    out = subprocess.run(
        [sys.executable, HELPER, *args], check=True, capture_output=True, text=True
    ).stdout
    # Helper mencetak JSON; ambil objek terakhir bila ada baris lain.
    start = out.rfind("\n{")
    return json.loads(out[start + 1:] if start >= 0 else out)


def fetch(url):
    with urllib.request.urlopen(url, timeout=60) as r:
        return r.status, r.read().decode(errors="replace")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--skip-build", action="store_true")
    ap.add_argument("--verify-string", default=None,
                    help="string yang harus ada di bundle JS halaman editor live")
    ap.add_argument("--zip", default="/tmp/creatoros-netlify.zip")
    args = ap.parse_args()

    if not args.skip_build:
        run(["npm", "run", "build"], cwd=ROOT)
    assemble(args.zip)

    deploy = helper_json("deploy-zip", "--site", SITE_ID, "--zip", args.zip)
    deploy_id = deploy.get("id") or deploy.get("deploy_id")
    print("deploy:", deploy_id, deploy.get("state"))
    deadline = time.time() + 600
    state = deploy.get("state")
    while state not in ("ready", "error") and time.time() < deadline:
        time.sleep(5)
        status = helper_json(
            "deploy-status", "--site", SITE_ID, "--deploy", deploy_id)
        state = status.get("state")
        print("  state:", state, flush=True)
    if state != "ready":
        raise SystemExit(f"Deploy tidak ready (state={state}).")

    code, html = fetch(f"{SITE_URL}/dashboard/video-studio")
    print(f"GET /dashboard/video-studio -> HTTP {code} ({len(html)} byte)")
    if code != 200:
        raise SystemExit("Halaman editor live bukan HTTP 200.")
    if args.verify_string:
        chunks = sorted(set(re.findall(r"_next/static/chunks/[^\"']+\.js", html)))
        # Chunk halaman editor tidak selalu dirujuk langsung di HTML awal;
        # cari juga lewat manifest chunk yang dirujuk bundle utama tidak
        # cukup, jadi periksa semua chunk yang disebut HTML + cari string
        # di chunk editor dari build lokal untuk tahu nama filenya.
        found = args.verify_string in html
        checked = []
        if not found:
            local_chunks = []
            static_dir = os.path.join(ROOT, ".next", "static", "chunks")
            for dirpath, _d, files in os.walk(static_dir):
                for name in files:
                    if name.endswith(".js"):
                        full = os.path.join(dirpath, name)
                        if args.verify_string in open(full, errors="replace").read():
                            local_chunks.append(
                                "_next/static/chunks/"
                                + os.path.relpath(full, static_dir))
            for chunk in local_chunks:
                code, body = fetch(f"{SITE_URL}/{chunk}")
                checked.append((chunk, code))
                if code == 200 and args.verify_string in body:
                    found = True
        print("verify-string:", repr(args.verify_string),
              "ditemukan" if found else "TIDAK ditemukan", checked)
        if not found:
            raise SystemExit("String fitur tidak ada di bundle live.")
    print("Deploy live terverifikasi:", SITE_URL)


if __name__ == "__main__":
    main()
