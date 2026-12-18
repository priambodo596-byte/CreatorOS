#!/usr/bin/env python3
"""Kirim email pemberitahuan pendaftar baru ke pemilik CreatorOS.

Memanggil Edge Function owner-users aksi processNotifications dengan
kredensial service-role dari Secure Vault (custom.supabase-creatoros)
lewat surrogate; kunci aslinya tidak pernah dicetak/disimpan.
Dijalankan pemeriksa antrean berkala yang sama dengan otomatisasi
email. Pemberitahuan ini ke pemilik (admin@creatoros.biz.id), bukan
otomatisasi email ke pengguna.
"""
import json
import sys
import urllib.error
import urllib.request

sys.path.insert(0, "/opt/muse/skills/custom-connector-setup/bin")
from dynamic_credentials import add_surrogate_to_request, read_json_response

URL = "https://yjobfhnjitsfaaijwggv.supabase.co/functions/v1/owner-users"


def main() -> int:
    req = urllib.request.Request(
        URL,
        data=json.dumps({"action": "processNotifications"}).encode(),
        method="POST",
    )
    req.add_header("Content-Type", "application/json")
    req.add_header("User-Agent", "muse")
    add_surrogate_to_request(
        req,
        "custom.supabase-creatoros",
        allowed_hosts=["yjobfhnjitsfaaijwggv.supabase.co"],
    )
    try:
        with urllib.request.urlopen(req, timeout=60) as resp:
            body = read_json_response(resp)
            print(json.dumps({"status": resp.status, "result": body}))
            return 0
    except urllib.error.HTTPError as e:
        print(json.dumps({"status": e.code, "error": e.read().decode("utf-8", "replace")[:300]}))
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
