#!/usr/bin/env python3
"""Sinkronisasi Pipeline Video CreatorOS dengan antrean ai_studio_jobs.

Dijalankan pengecek antrean Muse (±2 menit) setelah job teks provider
selesai: tahap yang job-nya done ditulis hasilnya; tahap gerbang (3, 7)
berhenti di waiting_approval menunggu Rio; tahap lain otomatis
mengantrekan tahap berikutnya (prompt dibangun lib/video-pipeline-
engine.mjs lewat node, sama persis dengan UI). Tahap 8 publishing tidak
pernah dijalankan worker ini — publish hanya setelah approval final Rio
lewat Upload Center/jalur platform yang ada. Setelah tahap 5 selesai,
worker ini merender FILE VIDEO MP4 nyata dari storyboard tahap 3 lewat
scripts/pipeline-render.py (karakter ilustrasi vektor + dialog/narasi TTS +
subtitle terbakar + musik orisinal) dan menautkannya ke tahap 5/7,
supaya Rio bisa memutarnya di halaman Pipeline Video sebelum approval.

Usage: python3 scripts/pipeline-worker.py
Exit 0 selalu bila sinkronisasi jalan; JSON ringkasan ke stdout.
"""
import fcntl
import json
import os
import subprocess
import sys

ROOT = os.environ.get("CREATOROS_ROOT") or os.path.dirname(
    os.path.dirname(os.path.abspath(__file__)))

if os.environ.get("SUPABASE_SERVICE_ROLE_KEY"):
    # Worker selalu-nyala di VPS Rio: kredensial dari environment.
    sys.path.insert(0, os.path.join(ROOT, "scripts", "agent-worker"))
    import supabase_api as queue  # noqa: E402
else:
    # Cadangan: pengecek antrean Muse lewat connector (surrogate).
    sys.path.insert(
        0, os.path.expanduser(
            "~/workspace/custom-connectors/custom.supabase-creatoros/bin")
    )
    import ai_studio_jobs as queue  # noqa: E402
PIPELINES = f"https://{queue.HOST}/rest/v1/video_pipelines"
STAGES = f"https://{queue.HOST}/rest/v1/video_pipeline_stages"
MESSAGES = f"https://{queue.HOST}/rest/v1/agent_messages"
AGENT_NAMES = {
    0: "Rio", 1: "Agen Riset", 2: "Agen Strategist",
    3: "Agen Script & Storyboard", 4: "Agen Aset", 5: "Agen Produksi",
    6: "Agen Editor / Quality Control", 7: "Agen Optimasi Sosial Media",
    8: "Agen Publishing", 9: "Agen Analitik",
}
MAX_RETURNS = 2
GATE_STAGES = {3, 7}
# Keputusan Rio 2026-12-18: teks hanya DeepSeek murah -> Gemini cadangan.
TIER_MODELS = {
    "murah": ["deepseek-v3", "gemini-35"],
    "kualitas": ["deepseek-v3", "gemini-35"],
    "premium": ["deepseek-v3", "gemini-35"],
}
STAGE_TIER = {1: "kualitas", 2: "kualitas", 3: "kualitas", 4: "murah",
              5: "murah", 6: "kualitas", 7: "murah", 9: "kualitas"}


def log_message(pipeline, from_stage, to_stage, kind, summary,
                payload=None, status="accepted", to_agent=None):
    try:
        queue.api("POST", MESSAGES, {
            "pipeline_id": pipeline["id"], "user_id": pipeline["user_id"],
            "from_stage": from_stage, "to_stage": to_stage,
            "from_agent": AGENT_NAMES.get(from_stage, f"Tahap {from_stage}"),
            "to_agent": to_agent or AGENT_NAMES.get(to_stage, f"Tahap {to_stage}"),
            "kind": kind, "summary": summary,
            "payload": payload or {}, "status": status,
        }, prefer="return=representation")
    except Exception:
        pass  # log komunikasi tidak boleh menggagalkan pipeline


def validate_output(stage_no, text):
    code = (
        "import { validateStageOutput } from './lib/agent-orchestration.mjs';"
        "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>{"
        "const {stage,text}=JSON.parse(d);"
        "process.stdout.write(JSON.stringify(validateStageOutput(stage,text)));});"
    )
    proc = subprocess.run(
        ["node", "--input-type=module", "-e", code],
        input=json.dumps({"stage": stage_no, "text": text or ""}),
        capture_output=True, text=True, cwd=ROOT, timeout=30,
    )
    if proc.returncode != 0:
        return {"ok": False, "handoff": None,
                "problems": [f"Validasi handoff gagal: {proc.stderr[:200]}"]}
    return json.loads(proc.stdout)


def channel_analytics_snapshot(user_id):
    """Snapshot monitoring channel nyata dari Edge Function agent-worker.

    Di VPS memakai service role (supabase_api.function_post); jalur
    cadangan Muse memakai surrogate connector yang sama-sama service
    role. Gagal = string kosong, agen menyatakan jujur tanpa angka.
    """
    try:
        if hasattr(queue, "function_post"):
            status, body = queue.function_post(
                "agent-worker",
                {"action": "channelAnalytics", "userId": user_id},
                timeout=90)
            if status == 200 and isinstance(body, dict):
                return body.get("snapshot") or ""
            return ""
        _, body = queue.api(
            "POST", f"https://{queue.HOST}/functions/v1/agent-worker",
            {"action": "channelAnalytics", "userId": user_id})
        return (body or {}).get("snapshot") or ""
    except Exception:
        return ""


def build_prompt(stage_no, pipeline, previous, revision_note=None,
                 video_evidence="", analytics_context=""):
    ctx = {
        "idea": pipeline["idea"],
        "notes": pipeline.get("notes") or "",
        "format": pipeline.get("format") or "",
        "style": pipeline.get("style") or "karakter-2d",
        "videoModel": pipeline.get("video_model") or "",
        "platforms": pipeline.get("platforms") or [],
        "previous": previous,
        "revisionNote": revision_note or "",
        "videoEvidence": video_evidence,
        "analyticsContext": analytics_context,
    }
    code = (
        "import { buildStagePrompt } from './lib/video-pipeline-engine.mjs';"
        "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>{"
        "const {stage,ctx}=JSON.parse(d);"
        "process.stdout.write(buildStagePrompt(stage,ctx));});"
    )
    proc = subprocess.run(
        ["node", "--input-type=module", "-e", code],
        input=json.dumps({"stage": stage_no, "ctx": ctx}),
        capture_output=True, text=True, cwd=ROOT, timeout=30,
    )
    if proc.returncode != 0:
        raise RuntimeError(f"buildStagePrompt gagal: {proc.stderr[:300]}")
    return proc.stdout


def enqueue_next(pipeline, stage_no, revision_note=None):
    _, stages = queue.api(
        "GET", f"{STAGES}?select=*&pipeline_id=eq.{pipeline['id']}&order=stage_no.asc")
    previous = [
        {"no": s["stage_no"], "title": s["title"], "result": s["result_text"],
         "handoff": s.get("handoff") or {}}
        for s in stages if s["stage_no"] < stage_no and s.get("result_text")
    ]
    # Bukti file render tahap 5 untuk QC/optimasi (metadata terukur
    # worker, bukan klaim teks): dimensi, durasi, audio, sumber
    # visual/suara, karakter, bait, lirik.
    video_evidence = ""
    stage5 = next((s for s in stages if s["stage_no"] == 5), None)
    video = ((stage5 or {}).get("provider") or {}).get("video")
    if video and stage_no >= 6:
        keep = {k: video.get(k) for k in (
            "public_url", "duration_seconds", "width", "height",
            "has_audio", "size_bytes", "scene_count", "voice_source",
            "visual_source", "animation", "music_source", "characters",
            "frame_title", "internal_text_on_frame", "background",
            "reference_image_count", "parallax_layers",
            "parallax_amplitudes_px",
            "character_specs", "verses", "lyrics", "product_ad") if video.get(k) is not None}
        video_evidence = json.dumps(keep, ensure_ascii=False)
    analytics_context = (
        channel_analytics_snapshot(pipeline["user_id"])
        if stage_no == 9 else "")
    prompt = build_prompt(stage_no, pipeline, previous, revision_note,
                          video_evidence, analytics_context)
    tier = STAGE_TIER[stage_no]
    params = {
        "feature": "pipeline-video",
        "pipeline_id": pipeline["id"],
        "pipeline_stage": stage_no,
        "provider": "vpsmurah",
        "tier": tier,
        "model_chain": TIER_MODELS[tier],
        "max_tokens": 2500 if tier == "kualitas" else 1500,
        **({"analytics_snapshot": True} if analytics_context else {}),
    }
    _, jobs = queue.api(
        "POST", queue.BASE,
        {"user_id": pipeline["user_id"], "kind": "script", "prompt": prompt,
         "params": params, "status": "pending"},
        prefer="return=representation")
    job = jobs[0]
    queue.api("PATCH",
              f"{STAGES}?pipeline_id=eq.{pipeline['id']}&stage_no=eq.{stage_no}",
              {"status": "queued", "job_id": job["id"], "error_message": None},
              prefer="return=representation")
    queue.api("PATCH", f"{PIPELINES}?id=eq.{pipeline['id']}",
              {"status": "running", "current_stage": stage_no},
              prefer="return=representation")
    if not revision_note:
        log_message(
            pipeline, stage_no - 1 if stage_no > 1 else 0, stage_no,
            "dispatch",
            f"Konteks terstruktur + handoff tahap sebelumnya dikirim ke "
            f"{AGENT_NAMES[stage_no]}.",
            {"job_id": job["id"]})
    return job["id"]


VIDEO_MODEL_KEYS = f"https://{queue.HOST}/rest/v1/video_model_keys"


def vegetable_world_blocked(pipeline):
    """Gaya Vegetable World butuh model video AI terhubung.

    Tanpa API key tersimpan di Pengaturan > Model AI, tahap produksi
    berhenti jujur (tidak turun diam-diam ke render vektor 2D).
    """
    if (pipeline.get("style") or "karakter-2d") != "vegetable-world":
        return None
    try:
        _, rows = queue.api(
            "GET",
            f"{VIDEO_MODEL_KEYS}?select=provider,selected_model,"
            "api_key_ciphertext")
    except Exception:
        rows = []
    connected = [r for r in (rows or []) if r.get("api_key_ciphertext")]
    if connected:
        return None
    return (
        "Tahap produksi berhenti: gaya Vegetable World membutuhkan model "
        "video AI, tetapi belum ada provider terhubung. Sambungkan API key "
        "model video (Seedance/Kling/Veo/Runway) di Pengaturan > Model AI, "
        "lalu jalankan ulang tahap produksi. Hasil tidak diganti animasi "
        "vektor 2D."
    )


def render_video(pipeline):
    """Render MP4 nyata untuk pipeline ini; gagal tidak menggagalkan teks."""
    python = os.path.join(ROOT, ".tts-venv", "bin", "python")
    if not os.path.exists(python):
        python = sys.executable
    # Satu render saja dalam satu waktu: pengecek antrean berjalan tiap
    # ±2 menit, render bersamaan hanya saling memperlambat sampai timeout.
    lock_fh = open(os.path.join(ROOT, ".pipeline-render.lock"), "w")
    try:
        fcntl.flock(lock_fh, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        lock_fh.close()
        return {"ok": False, "skipped": True,
                "error": "Render lain masih berjalan; dilewati run ini."}
    try:
        proc = subprocess.run(
            [python, os.path.join(ROOT, "scripts", "pipeline-render.py"),
             pipeline["id"], "--force"],
            capture_output=True, text=True, cwd=ROOT, timeout=900)
        if proc.returncode != 0:
            log_message(pipeline, 5, 6, "return",
                        "Render video tahap 5 gagal, paket teks tetap diteruskan: "
                        + (proc.stderr or proc.stdout)[-300:],
                        {}, status="returned")
            return {"ok": False, "error": (proc.stderr or "")[-300:]}
        log_message(pipeline, 5, 6, "handoff",
                    "File video MP4 hasil render tahap 5 diteruskan ke Agen "
                    "Editor/QC dan menunggu approval Rio di gerbang final.",
                    {})
        return {"ok": True}
    except Exception as e:  # render tidak boleh menggagalkan pipeline teks
        return {"ok": False, "error": str(e)[:300]}
    finally:
        lock_fh.close()



INTERNAL_FRAME_MARKERS = ("master production prompt", "production prompt",
                          "role ai agent", "handoff", "catatan kerja")

def qc_metadata_problems(pipeline):
    """Gerbang QC deterministik dari metadata render tahap 5.

    Kasus 22 Des 2026: banner MASTER PRODUCTION PROMPT lolos sampai
    Approval karena QC teks hanya memberi verdict, worker tetap maju.
    Sekarang metadata frame diperiksa mesin sebelum tahap 7.
    """
    _, stages = queue.api(
        "GET", f"{STAGES}?select=provider&pipeline_id=eq.{pipeline['id']}"
               "&stage_no=eq.5")
    video = (((stages or [{}])[0].get("provider") or {}).get("video") or {})
    problems = []
    if not video:
        return ["File video hasil render tahap 5 belum ada."]
    if "pitch-per-karakter" in str(video.get("voice_source") or ""):
        problems.append("Suara pitch-shift terdengar kartun; render ulang suara manusia dewasa natural.")
    if video.get("internal_text_on_frame") is True:
        problems.append("Teks internal/prompt tampil di frame video.")
    frame_title = str(video.get("frame_title") or "").lower()
    if any(m in frame_title for m in INTERNAL_FRAME_MARKERS):
        problems.append(f"Banner frame berisi teks internal: {video.get('frame_title')}")
    if int(video.get("reference_image_count") or 0) > 0:
        amp = video.get("parallax_amplitudes_px") or {}
        if (int(video.get("parallax_layers") or 0) < 3
                or int(amp.get("depan") or 0) <= int(amp.get("latar") or 0)):
            problems.append(
                "Gambar referensi belum dianimasikan 2.5D parallax "
                "(metadata gerak lapis tidak ada/kurang); gerak kamera "
                "datar tidak lolos, render ulang.")
    fmt = (pipeline.get("format") or "").lower()
    dur = float(video.get("duration_seconds") or 0)
    if "30-60" in fmt and dur and dur < 30:
        problems.append(f"Durasi {dur:.1f} detik di bawah rentang format 30-60 detik.")
    if (pipeline.get("style") or "") == "iklan-produk":
        ad = video.get("product_ad") or {}
        if "iklan-produk" not in str(video.get("visual_source") or ""):
            problems.append("Render iklan produk tidak berlabel visual iklan-produk.")
        if not ad.get("name") or not ad.get("cta"):
            problems.append("Metadata iklan produk tidak memuat nama produk/CTA formulir.")
        if ad.get("price_promo") and ad.get("price_on_frame") is not True:
            problems.append("Harga/promo formulir tidak tampil terbaca di frame iklan.")
        if ad.get("cta") and ad.get("cta_on_frame") is not True:
            problems.append("CTA formulir tidak tampil di adegan terakhir iklan.")
        if int(ad.get("photo_count") or 0) != int(video.get("reference_image_count") or 0):
            problems.append("Foto produk formulir tidak konsisten dengan gambar referensi render.")
        if "30-60" in fmt and dur > 68:
            problems.append(f"Durasi iklan {dur:.1f} detik di atas format 30-60 detik.")
    return problems

def sweep_missing_videos(actions):
    """Pipeline lama tahap 5 done tapi belum punya file video: render."""
    try:
        _, stages = queue.api(
            "GET", f"{STAGES}?select=pipeline_id,provider"
                   "&stage_no=eq.5&status=eq.done")
    except Exception:
        return
    for st in stages or []:
        if ((st.get("provider") or {}).get("video")):
            continue
        _, pipes = queue.api(
            "GET", f"{PIPELINES}?select=*&id=eq.{st['pipeline_id']}")
        if pipes and pipes[0]["status"] != "rejected" \
                and not vegetable_world_blocked(pipes[0]):
            result = render_video(pipes[0])
            if not result.get("skipped"):
                actions.append({"pipeline": st["pipeline_id"], "stage": 5,
                                "action": "video_rendered" if result["ok"]
                                else "video_render_failed",
                                "error": result.get("error")})



def sweep_analytics(actions):
    """Pipeline siap publish/sudah terbit: tahap 9 Agen Analitik
    dikerjakan agen server otomatis (monitoring channel), tidak
    menunggu Manual/Muse. Satu per run supaya hemat saldo teks."""
    try:
        _, stages = queue.api(
            "GET",
            f"{STAGES}?select=pipeline_id,status&stage_no=eq.9"
            "&status=in.(waiting,manual)&order=created_at.asc&limit=20")
    except Exception:
        return
    for st in stages or []:
        _, pipes = queue.api(
            "GET", f"{PIPELINES}?select=*&id=eq.{st['pipeline_id']}")
        if not pipes:
            continue
        pipeline = pipes[0]
        if pipeline["status"] not in ("ready_to_publish", "published"):
            continue
        job_id = enqueue_next(pipeline, 9)
        actions.append({"pipeline": pipeline["id"], "stage": 9,
                        "action": "analytics_enqueued", "job_id": job_id})
        return

AGENTS = f"https://{queue.HOST}/rest/v1/ai_agents"
AGENT_RUNS = f"https://{queue.HOST}/rest/v1/agent_runs"
PIPELINE_STAGE_DEFS = [
    (1, "research", "AI Idea Research"), (2, "strategy", "AI Content Strategist"),
    (3, "script", "AI Script & Storyboard"), (4, "assets", "AI Asset Generation"),
    (5, "production", "AI Video Production"), (6, "qc", "AI Quality Control"),
    (7, "optimization", "AI Social Media Optimization"),
    (8, "publishing", "Auto Publishing"), (9, "analytics", "AI Performance Analytics"),
]


def parse_analytics_routes(text):
    code = (
        "import { parseAnalyticsRoutes } from './lib/analytics-routing.mjs';"
        "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>{"
        "process.stdout.write(JSON.stringify(parseAnalyticsRoutes(d)));});"
    )
    proc = subprocess.run(
        ["node", "--input-type=module", "-e", code],
        input=text or "", capture_output=True, text=True, cwd=ROOT, timeout=30,
    )
    if proc.returncode != 0:
        return []
    return json.loads(proc.stdout)


def route_stage9_analytics(pipeline, result_text):
    """Arahan tahap 9 diteruskan ke agen perbaikan yang sesuai.

    Tugas agen preset menjadi agent_runs pending (automation-worker
    menjalankannya, hasil masuk Approval Rio); tugas pipeline-video
    menjadi pipeline baru dengan gerbang approval tahap 3/7. Dedupe
    kunci tugas sama 7 hari per user. Tidak ada publish otomatis.
    """
    import datetime as _dt
    records = []
    routes = parse_analytics_routes(result_text)
    if not routes:
        return records
    since = (_dt.datetime.now(_dt.timezone.utc)
             - _dt.timedelta(days=7)).isoformat()
    seen = set()
    try:
        _, runs = queue.api(
            "GET", f"{AGENT_RUNS}?select=result&user_id=eq.{pipeline['user_id']}"
                   f"&created_at=gte.{since}&order=created_at.desc&limit=200")
        for r in runs or []:
            k = ((r.get("result") or {}).get("analytics_task") or {}).get("dedupe_key")
            if k:
                seen.add(k)
        _, pipes = queue.api(
            "GET", f"{PIPELINES}?select=notes&user_id=eq.{pipeline['user_id']}"
                   f"&created_at=gte.{since}&order=created_at.desc&limit=100")
        for p in pipes or []:
            notes = p.get("notes") or ""
            if "[arahan-analitik:" in notes:
                seen.add(notes.split("[arahan-analitik:", 1)[1].split("]", 1)[0])
    except Exception:
        pass
    try:
        _, agents = queue.api(
            "GET", f"{AGENTS}?select=*&user_id=eq.{pipeline['user_id']}&limit=100")
    except Exception:
        agents = []
    for route in routes:
        dedupe_key = f"{pipeline['user_id']}:{route['target']}:{route['key']}"
        base = {"target": route["target"], "target_name": route["targetName"],
                "key": route["key"], "task": route["task"],
                "evidence": route["evidence"], "priority": route["priority"]}
        if dedupe_key in seen:
            records.append({**base, "status": "skipped_duplicate"})
            continue
        try:
            if route["target"] == "pipeline-video":
                _, created = queue.api("POST", PIPELINES, {
                    "user_id": pipeline["user_id"],
                    "idea": route["task"][:300],
                    "notes": (
                        f"Arahan Agen Analitik tahap 9 pipeline: {route['task']}\n"
                        f"Bukti angka: {route['evidence'] or '-'}\n"
                        f"Prioritas: {route['priority']}\n"
                        f"[arahan-analitik:{dedupe_key}]"),
                    "format": pipeline.get("format") or "Shorts/Reels vertikal 30-60 detik",
                    "style": pipeline.get("style") or "karakter-2d",
                    "platforms": pipeline.get("platforms") or ["youtube", "facebook", "instagram"],
                    "parent_pipeline_id": pipeline["id"],
                    "status": "running", "current_stage": 1,
                }, prefer="return=representation")
                new_pipe = created[0]
                for no, key, title in PIPELINE_STAGE_DEFS:
                    queue.api("POST", STAGES, {
                        "pipeline_id": new_pipe["id"],
                        "user_id": pipeline["user_id"],
                        "stage_no": no, "stage_key": key, "title": title,
                        "status": "manual" if no == 8 else "waiting",
                    }, prefer="return=representation")
                enqueue_next(new_pipe, 1)
                records.append({**base, "status": "created",
                                "pipeline_id": new_pipe["id"]})
            else:
                target = next(
                    (a for a in agents or []
                     if (a.get("config") or {}).get("preset_key") == route["target"]),
                    None)
                if not target:
                    records.append({**base, "status": "skipped_no_agent"})
                    continue
                _, created = queue.api("POST", AGENT_RUNS, {
                    "user_id": pipeline["user_id"],
                    "agent_id": target["id"],
                    "status": "pending",
                    "task": f"Arahan Agen Analitik: {route['task']}"[:200],
                    "logs": [],
                    "result": {
                        "source": "analytics-route",
                        "analytics_task": {
                            **route, "dedupe_key": dedupe_key,
                            "from": "pipeline-stage-9",
                            "origin_pipeline_id": pipeline["id"],
                        },
                    },
                    "progress": 0,
                }, prefer="return=representation")
                records.append({**base, "status": "created",
                                "agent_run_id": created[0]["id"]})
            seen.add(dedupe_key)
            log_message(
                pipeline, 9, 0, "dispatch",
                f"Arahan Agen Analitik diteruskan ke {route['targetName']}: "
                f"{route['task']} (bukti: {route['evidence'] or '-'}). "
                "Hasilnya masuk Approval Rio.",
                {"route": base}, status="accepted",
                to_agent=route["targetName"])
        except Exception as e:
            records.append({**base, "status": "failed", "error": str(e)[:300]})
    return records


def main():
    _, stages = queue.api(
        "GET",
        f"{STAGES}?select=*&status=in.(queued,running)&job_id=not.is.null"
        "&order=created_at.asc")
    actions = []
    for stage in stages or []:
        _, jobs = queue.api(
            "GET",
            f"{queue.BASE}?select=id,status,result_text,result,error_message"
            f"&id=eq.{stage['job_id']}")
        if not jobs:
            continue
        job = jobs[0]
        if job["status"] in ("pending", "in_progress"):
            if stage["status"] != "running" and job["status"] == "in_progress":
                queue.api("PATCH", f"{STAGES}?id=eq.{stage['id']}",
                          {"status": "running"}, prefer="return=representation")
            continue
        _, pipelines = queue.api(
            "GET", f"{PIPELINES}?select=*&id=eq.{stage['pipeline_id']}")
        if not pipelines:
            continue
        pipeline = pipelines[0]
        if pipeline["status"] == "rejected":
            continue
        if job["status"] == "failed":
            queue.api("PATCH", f"{STAGES}?id=eq.{stage['id']}",
                      {"status": "failed",
                       "error_message": job.get("error_message") or "Job gagal."},
                      prefer="return=representation")
            queue.api("PATCH", f"{PIPELINES}?id=eq.{pipeline['id']}",
                      {"status": "failed"}, prefer="return=representation")
            actions.append({"pipeline": pipeline["id"], "stage": stage["stage_no"],
                            "action": "failed"})
            continue
        # job done: validasi kontrak handoff antaragen sebelum diteruskan
        provider = (job.get("result") or {}).get("provider") or {}
        gate = stage["stage_no"] in GATE_STAGES
        check = validate_output(stage["stage_no"], job.get("result_text"))
        if not check["ok"] and (stage.get("return_count") or 0) < MAX_RETURNS:
            problems = "; ".join(check["problems"])
            next_stage = min(stage["stage_no"] + 1, 9)
            queue.api("PATCH", f"{STAGES}?id=eq.{stage['id']}",
                      {"return_count": (stage.get("return_count") or 0) + 1,
                       "error_message": f"Dikembalikan agen berikutnya: {problems}"},
                      prefer="return=representation")
            log_message(
                pipeline, next_stage, stage["stage_no"], "return",
                f"{AGENT_NAMES[next_stage]} mengembalikan pekerjaan ke "
                f"{AGENT_NAMES[stage['stage_no']]}: {problems}",
                {"problems": check["problems"],
                 "return_count": (stage.get("return_count") or 0) + 1},
                status="returned")
            job_id = enqueue_next(
                pipeline, stage["stage_no"],
                revision_note=(
                    "Pekerjaanmu dikembalikan agen berikutnya karena belum "
                    f"lengkap: {problems} Lengkapi hasil tahap ini dan akhiri "
                    "dengan blok handoff JSON yang valid."))
            actions.append({"pipeline": pipeline["id"], "stage": stage["stage_no"],
                            "action": "returned", "job_id": job_id,
                            "problems": check["problems"]})
            continue
        handoff = check.get("handoff") or {}
        existing_video = ((stage.get("provider") or {}).get("video"))
        if existing_video and not provider.get("video"):
            provider = {**provider, "video": existing_video}
        queue.api("PATCH", f"{STAGES}?id=eq.{stage['id']}",
                  {"status": "waiting_approval" if gate else "done",
                   "result_text": job.get("result_text"),
                   "handoff": handoff,
                   "provider": provider, "error_message": None},
                  prefer="return=representation")
        to_stage = 0 if gate else min(stage["stage_no"] + 1, 9)
        log_message(
            pipeline, stage["stage_no"], to_stage, "handoff",
            (handoff.get("keputusan")
             or f"Hasil tahap {stage['stage_no']} diterima"
                f"{' menunggu approval Rio' if gate else ''}."),
            {"handoff": handoff, "valid": check["ok"],
             "problems": check["problems"]})
        if gate:
            queue.api("PATCH", f"{PIPELINES}?id=eq.{pipeline['id']}",
                      {"status": "waiting_approval",
                       "current_stage": stage["stage_no"]},
                      prefer="return=representation")
            actions.append({"pipeline": pipeline["id"], "stage": stage["stage_no"],
                            "action": "waiting_approval", "idea": pipeline["idea"]})
        elif stage["stage_no"] == 9:
            queue.api("PATCH", f"{PIPELINES}?id=eq.{pipeline['id']}",
                      {"status": "done", "current_stage": 9},
                      prefer="return=representation")
            routed = route_stage9_analytics(pipeline, job.get("result_text"))
            actions.append({"pipeline": pipeline["id"], "stage": 9,
                            "action": "done", "analytics_routes": routed})
        elif stage["stage_no"] < 7:
            if stage["stage_no"] == 6:
                problems = qc_metadata_problems(pipeline)
                if problems and (stage.get("return_count") or 0) < 1:
                    # QC menolak: render ulang dengan renderer standar
                    # baru, lalu QC memeriksa lagi. Tidak diteruskan
                    # ke Approval final.
                    queue.api("PATCH", f"{STAGES}?id=eq.{stage['id']}",
                              {"return_count": (stage.get("return_count") or 0) + 1,
                               "error_message": "QC menolak: " + "; ".join(problems)},
                              prefer="return=representation")
                    log_message(pipeline, 6, 5, "return",
                                "Agen QC menolak hasil render: " + "; ".join(problems)
                                + " Agen Produksi render ulang.",
                                {"problems": problems}, status="returned")
                    rendered = render_video(pipeline)
                    job_id = enqueue_next(
                        pipeline, 6,
                        revision_note="Render ulang selesai setelah QC menolak: "
                        + "; ".join(problems)
                        + " Periksa metadata frame baru (frame_title, "
                          "internal_text_on_frame, background, character_specs).")
                    actions.append({**{"pipeline": pipeline["id"], "stage": 6,
                                       "action": "qc_rejected_rerender",
                                       "problems": problems,
                                       "render_ok": rendered.get("ok")}})
                    continue
                if problems:
                    queue.api("PATCH", f"{STAGES}?id=eq.{stage['id']}",
                              {"status": "failed",
                               "error_message": "QC menolak setelah render ulang: "
                               + "; ".join(problems)},
                              prefer="return=representation")
                    queue.api("PATCH", f"{PIPELINES}?id=eq.{pipeline['id']}",
                              {"status": "failed", "current_stage": 6},
                              prefer="return=representation")
                    actions.append({"pipeline": pipeline["id"], "stage": 6,
                                    "action": "qc_rejected_final",
                                    "problems": problems})
                    continue
            if stage["stage_no"] == 5:
                blocked = vegetable_world_blocked(pipeline)
                if blocked:
                    queue.api(
                        "PATCH", f"{STAGES}?id=eq.{stage['id']}",
                        {"status": "failed", "error_message": blocked},
                        prefer="return=representation")
                    queue.api(
                        "PATCH", f"{PIPELINES}?id=eq.{pipeline['id']}",
                        {"status": "failed", "current_stage": 5},
                        prefer="return=representation")
                    log_message(pipeline, 5, 0, "return", blocked, {},
                                status="returned")
                    actions.append({"pipeline": pipeline["id"], "stage": 5,
                                    "action": "blocked_no_video_model",
                                    "error": blocked})
                    continue
                rendered = render_video(pipeline)
                if not rendered.get("skipped"):
                    actions.append({"pipeline": pipeline["id"], "stage": 5,
                                    "action": "video_rendered" if rendered["ok"]
                                    else "video_render_failed",
                                    "error": rendered.get("error")})
            if stage["stage_no"] == 4:
                blocked = vegetable_world_blocked(pipeline)
                if blocked:
                    queue.api(
                        "PATCH",
                        f"{STAGES}?pipeline_id=eq.{pipeline['id']}&stage_no=eq.5",
                        {"status": "failed", "error_message": blocked},
                        prefer="return=representation")
                    queue.api(
                        "PATCH", f"{PIPELINES}?id=eq.{pipeline['id']}",
                        {"status": "failed", "current_stage": 5},
                        prefer="return=representation")
                    log_message(pipeline, 5, 0, "return", blocked, {},
                                status="returned")
                    actions.append({"pipeline": pipeline["id"], "stage": 5,
                                    "action": "blocked_no_video_model",
                                    "error": blocked})
                    continue
            job_id = enqueue_next(pipeline, stage["stage_no"] + 1)
            actions.append({"pipeline": pipeline["id"], "stage": stage["stage_no"],
                            "action": "advanced", "next_stage": stage["stage_no"] + 1,
                            "job_id": job_id})
    sweep_missing_videos(actions)
    sweep_analytics(actions)
    print(json.dumps({"ok": True, "actions": actions}, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
