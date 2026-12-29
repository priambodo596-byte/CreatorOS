#!/usr/bin/env python3
"""Worker agen CreatorOS selalu-nyala (jalan di VPS Rio, container Docker).

Menggantikan ketergantungan "Video baru menunggu antrean Muse": tiap siklus
±15 detik worker ini berurutan menjalankan

  1. heartbeat upsert agent_worker_status id=1 (thread terpisah, tiap 30 dtk,
     supaya tetap segar selama render panjang),
  2. Edge Function agent-worker {action: processTextJobs, limit: 3}
     (job teks provider),
  3. node scripts/automation-worker.mjs run
     (agen terjadwal, otomatisasi email, draft approval),
  4. python3 scripts/pipeline-worker.py
     (tahap Pipeline Video + render MP4),
     python3 scripts/video-clipper.py (AI Clipper: deteksi momen scene-cut
     + energi audio, klip vertikal MP4), scripts/video-worker.py tanpa
     argumen (ekspor timeline Video Editor), preview-proxy-worker.py dan
     thumbnail-worker.py (render thumbnail 1280x720),
  5. Edge Function owner-users {action: processNotifications}
     (email pemberitahuan pendaftar baru ke pemilik).

Tiap langkah punya timeout sendiri; error dicatat ringkas (tanpa rahasia)
dan loop tidak pernah mati karena satu langkah gagal — termasuk bila Edge
Function agent-worker / tabel agent_worker_status belum terpasang.
Tidak pernah menerbitkan konten dan tidak pernah generate video berbayar;
approval Rio tetap gerbangnya.

Env wajib: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_ANON_KEY
(lihat supabase_api.py). Opsional: CREATOROS_ROOT, WORKER_INTERVAL_SECONDS.
"""
import json
import os
import signal
import subprocess
import sys
import threading
import time
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import supabase_api as sb  # noqa: E402

ROOT = os.environ.get("CREATOROS_ROOT") or os.path.dirname(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
INTERVAL = float(os.environ.get("WORKER_INTERVAL_SECONDS") or 15)
WIB = timezone(timedelta(hours=7))

_state = {"step": "mulai", "cycle": 0, "last": {}, "restricted": False}
_stop = threading.Event()


def log(msg):
    ts = datetime.now(WIB).strftime("%Y-%m-%d %H:%M:%S WIB")
    print(f"[{ts}] {msg}", flush=True)


def _short(text, limit=220):
    text = " ".join(str(text or "").split())
    return text[:limit] + ("…" if len(text) > limit else "")


def heartbeat():
    """Upsert agent_worker_status id=1; tabel belum ada = log sekali-sekali."""
    detail = {
        "host": os.environ.get("HOSTNAME") or "vps",
        "step": _state["step"],
        "cycle": _state["cycle"],
        "last": _state["last"],
        "interval_seconds": INTERVAL,
    }
    try:
        sb.api(
            "POST",
            f"{sb.SUPABASE_URL}/rest/v1/agent_worker_status?on_conflict=id",
            {"id": 1,
             "last_seen_at": datetime.now(timezone.utc).isoformat(),
             "detail": detail},
            prefer="resolution=merge-duplicates,return=minimal",
            timeout=20,
        )
        return True
    except Exception as e:  # tabel belum dibuat dsb: jangan crash
        # Supabase 402 exceed_egress_quota: berhenti memukul API (hemat
        # egress, tidak memperparah kuota) sampai siklus cek berikutnya.
        _state["restricted"] = "402" in str(e) or "exceed_egress" in str(e)
        log(f"heartbeat gagal (lanjut): {_short(e)}")
        return False


def _heartbeat_thread():
    while not _stop.wait(30):
        heartbeat()


def run_step(name, fn):
    _state["step"] = name
    started = time.monotonic()
    try:
        summary = fn()
        took = time.monotonic() - started
        _state["last"][name] = {"ok": True, "seconds": round(took, 1)}
        log(f"{name}: ok ({took:.1f} dtk) {_short(summary)}")
    except Exception as e:
        took = time.monotonic() - started
        _state["last"][name] = {"ok": False, "seconds": round(took, 1),
                                "error": _short(e, 160)}
        log(f"{name}: GAGAL ({took:.1f} dtk) {_short(e)}")


def step_text_jobs():
    status, body = sb.function_post(
        "agent-worker", {"action": "processTextJobs", "limit": 3},
        timeout=180)
    return f"HTTP {status} {_short(json.dumps(body, ensure_ascii=False), 160)}"


def step_owner_notify():
    status, body = sb.function_post(
        "owner-users", {"action": "processNotifications"}, timeout=90)
    return f"HTTP {status} {_short(json.dumps(body, ensure_ascii=False), 160)}"


def _subprocess_summary(proc):
    out = (proc.stdout or "").strip()
    summary = ""
    try:
        data = json.loads(out)
        if isinstance(data, dict):
            picked = {k: data[k] for k in (
                "ok", "actions", "approvals_created", "pending_approvals",
                "email_automation", "processed", "errors") if k in data}
            if isinstance(picked.get("actions"), list):
                picked["actions"] = [
                    {k: a.get(k) for k in ("pipeline", "stage", "action")
                     if isinstance(a, dict) and k in a}
                    for a in picked["actions"]]
            summary = json.dumps(picked or data, ensure_ascii=False)
    except ValueError:
        summary = out.splitlines()[-1] if out else ""
    if proc.returncode != 0:
        err = _short(proc.stderr or summary, 300)
        raise RuntimeError(f"exit {proc.returncode}: {err}")
    return summary


def step_automation():
    proc = subprocess.run(
        ["node", os.path.join(ROOT, "scripts", "automation-worker.mjs"),
         "run"],
        capture_output=True, text=True, cwd=ROOT, timeout=600)
    return _subprocess_summary(proc)


def step_pipeline():
    proc = subprocess.run(
        [sys.executable, os.path.join(ROOT, "scripts", "pipeline-worker.py")],
        capture_output=True, text=True, cwd=ROOT, timeout=1500)
    return _subprocess_summary(proc)


def step_preview_proxy():
    proc = subprocess.run(
        [sys.executable,
         os.path.join(ROOT, "scripts", "preview-proxy-worker.py")],
        capture_output=True, text=True, cwd=ROOT, timeout=1500)
    return _subprocess_summary(proc)


def step_clipper():
    proc = subprocess.run(
        [sys.executable, os.path.join(ROOT, "scripts", "video-clipper.py")],
        capture_output=True, text=True, cwd=ROOT, timeout=1500)
    return _subprocess_summary(proc)


def step_video_editor_export():
    proc = subprocess.run(
        [sys.executable, os.path.join(ROOT, "scripts", "video-worker.py")],
        capture_output=True, text=True, cwd=ROOT, timeout=1500)
    return _subprocess_summary(proc)


def step_thumbnail():
    proc = subprocess.run(
        [sys.executable, os.path.join(ROOT, "scripts", "thumbnail-worker.py")],
        capture_output=True, text=True, cwd=ROOT, timeout=1500)
    return _subprocess_summary(proc)


STEPS = [
    ("agent-worker/processTextJobs", step_text_jobs),
    ("automation-worker", step_automation),
    ("pipeline-worker", step_pipeline),
    ("preview-proxy-worker", step_preview_proxy),
    ("video-clipper", step_clipper),
    ("video-editor-export", step_video_editor_export),
    ("thumbnail-worker", step_thumbnail),
    ("owner-users/processNotifications", step_owner_notify),
]


def main():
    if not sb.has_env():
        log("FATAL: SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY belum ada; "
            "worker berhenti (periksa .env container).")
        return 1

    def _term(signum, _frame):
        log(f"sinyal {signum} diterima, worker berhenti setelah langkah ini.")
        _stop.set()

    signal.signal(signal.SIGTERM, _term)
    signal.signal(signal.SIGINT, _term)

    log(f"creatoros-agent-worker mulai: root={ROOT} interval={INTERVAL:.0f} dtk "
        f"supabase={sb.HOST}")
    threading.Thread(target=_heartbeat_thread, daemon=True).start()

    while not _stop.is_set():
        _state["cycle"] += 1
        cycle_start = time.monotonic()
        heartbeat()
        if _state.get("restricted"):
            log("Supabase restricted (egress quota): worker istirahat 1 jam, "
                "tidak memanggil API.")
            _stop.wait(3600)
            continue
        for name, fn in STEPS:
            if _stop.is_set():
                break
            run_step(name, fn)
        _state["step"] = "menunggu siklus berikutnya"
        elapsed = time.monotonic() - cycle_start
        wait = max(3.0, INTERVAL - elapsed)
        _stop.wait(wait)
    log("worker berhenti bersih.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
