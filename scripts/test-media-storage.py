#!/usr/bin/env python3
"""Uji storage media VPS lokal: upload, signed URL, Range, 403, 404."""
import os
import subprocess
import sys
import time
import urllib.error
import urllib.request

ROOT = os.path.dirname(os.path.abspath(__file__))
env = {**os.environ, "MEDIA_ROOT": "/tmp/media-test-creatoros",
       "MEDIA_STORAGE_SECRET": "testsecret", "MEDIA_PORT": "18787",
       "MEDIA_MIN_FREE_BYTES": "1048576",
       "MEDIA_STORAGE_URL": "http://127.0.0.1:18787",
       "MEDIA_PUBLIC_URL": "http://127.0.0.1:18787"}
proc = subprocess.Popen(
    [sys.executable, os.path.join(ROOT, "media-storage-server.py")], env=env)
try:
    for _ in range(50):
        try:
            urllib.request.urlopen("http://127.0.0.1:18787/media/health")
            break
        except Exception:  # noqa: BLE001
            time.sleep(0.1)
    os.environ.update(env)
    sys.path.insert(0, ROOT)
    import media_storage as ms  # noqa: E402

    raw = b"ftypmp42" + b"x" * 5000
    url = ms.upload("clips", "user1/test.mp4", raw, "video/mp4")
    assert urllib.request.urlopen(url).read() == raw
    req = urllib.request.Request(url, headers={"Range": "bytes=0-99"})
    res = urllib.request.urlopen(req)
    assert res.status == 206 and len(res.read()) == 100
    try:
        urllib.request.urlopen(
            "http://127.0.0.1:18787/media/files/clips/user1/test.mp4")
        raise SystemExit("URL tanpa tanda tangan seharusnya ditolak")
    except urllib.error.HTTPError as exc:
        assert exc.code == 403
    assert ms.download("clips", "user1/test.mp4") == raw
    assert ms.download("clips", "nope.mp4") is None
    print("test-media-storage: OK")
finally:
    proc.terminate()
