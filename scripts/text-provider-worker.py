#!/usr/bin/env python3
"""Worker provider teks VPS Murah untuk antrean Agen AI / AI Studio CreatorOS.

Alur sesuai permintaan Rio (Muse memantau pekerjaan Agen AI):
job teks masuk `ai_studio_jobs` dengan params.provider="vpsmurah";
pengecek antrean Muse (±2 menit) menjalankan worker ini per job.
Worker mengklaim job, memanggil API OpenAI-compatible VPS Murah
(base https://my.vpsmurah.co.id/api/v1) lewat helper konektor
custom.vpsmurah-ai (key tersimpan aman di Muse, tidak pernah dicetak),
mencoba model sesuai rantai routing utama→cadangan, lalu menulis
hasil + model + usage token kembali ke job yang sama.

Aturan Rio 2026-12-22: script ini memakai key Muse milik pemilik,
jadi hanya boleh untuk job pemilik CreatorOS (allowlist landing_editors).
Job member lain ditolak di sini; member memakai key/saldonya sendiri
lewat worker server. Bila semua model gagal (mis. saldo habis), job
pemilik TIDAK digagalkan:
job dikembalikan ke antrean dengan params.provider_fallback="muse"
agar dikerjakan Muse sendiri pada run yang sama, dan worker keluar
dengan exit code 3. Job riset ide: ide dari model disimpan worker ke
content_items dan result JSON diisi persis bentuk yang UI harapkan.

Routing model harus sama dengan lib/text-provider.ts.

Usage: python3 scripts/text-provider-worker.py <job-id>
Exit: 0 selesai provider, 3 fallback ke Muse, 2 sudah diklaim, 1 error.
"""
import json
import os
import re
import subprocess
import sys
import tempfile

sys.path.insert(
    0, os.path.expanduser("~/workspace/custom-connectors/custom.supabase-creatoros/bin")
)
import ai_studio_jobs as queue  # noqa: E402  (api(), BASE, HOST)

VPS_HELPER = os.path.expanduser(
    "~/workspace/custom-connectors/custom.vpsmurah-ai/bin/vpsmurah_ai.py"
)
VPS_BASE = "https://my.vpsmurah.co.id/api/v1"
CONTENT_BASE = f"https://{queue.HOST}/rest/v1/content_items"

# Keputusan Rio 2026-12-18: teks hanya DeepSeek murah -> Gemini cadangan.
TIER_MODELS = {
    "murah": ["deepseek-v3", "gemini-35"],
    "kualitas": ["deepseek-v3", "gemini-35"],
    "premium": ["deepseek-v3", "gemini-35"],
}
TEXT_CHAIN = ["deepseek-v3", "gemini-35"]
NON_TEXT_FEATURES = {
    "video-clipper", "youtube-download-own", "scene-detect", "scene-export",
    "video-editor-export", "video-preview-proxy", "thumbnail-generate", "thumbnail", "subtitles",
    "transcription", "hook-analyzer", "video-analyzer",
}
MAX_PROMPT_CHARS = 24000

SYSTEM_BASE = (
    "Kamu asisten konten untuk kreator Indonesia (channel Pridev: pejuang "
    "rupiah, cerita chat fiksi, keseharian pekerja). Jawab dalam Bahasa "
    "Indonesia kecuali diminta bahasa lain. Hasil harus nyata dan bisa "
    "langsung dipakai, bukan templat kosong. Jangan mengarang metrik, "
    "skor CTR/retention, atau data yang tidak diberikan. Konten harus "
    "orisinal; jangan meniru persis karya kreator lain."
)


def routing_for(job):
    params = job.get("params") or {}
    tier = params.get("tier") or "murah"
    # Job lama bisa membawa rantai model mahal; paksa standar Rio sekarang
    # (DeepSeek utama, Gemini cadangan) apa pun isi params lama.
    max_tokens = params.get("max_tokens") or 1500
    return tier, list(TEXT_CHAIN), int(max_tokens)


def call_model(model, prompt, system, max_tokens):
    with tempfile.TemporaryDirectory() as td:
        pf = os.path.join(td, "prompt.txt")
        sf = os.path.join(td, "system.txt")
        with open(pf, "w") as f:
            f.write(prompt)
        with open(sf, "w") as f:
            f.write(system)
        proc = subprocess.run(
            [sys.executable, VPS_HELPER, "chat", "--base", VPS_BASE,
             "--model", model, "--prompt-file", pf, "--system-file", sf,
             "--max-tokens", str(max_tokens)],
            capture_output=True, text=True, timeout=180,
        )
    try:
        out = json.loads(proc.stdout)
    except Exception:
        return None, {"model": model, "status": None,
                      "error": "Respons provider tidak bisa dibaca."}
    status, body = out.get("status"), out.get("body") or {}
    if status == 200:
        try:
            text = body["choices"][0]["message"]["content"].strip()
        except Exception:
            text = ""
        if text:
            return (text, body.get("usage") or {}), None
        return None, {"model": model, "status": status,
                      "error": "Model membalas kosong."}
    err = ""
    if isinstance(body, dict):
        e = body.get("error")
        err = e.get("message", "") if isinstance(e, dict) else str(e or "")
    if status == 402:
        friendly = "Saldo/kredit VPS Murah habis; top-up dulu di dashboard VPS Murah."
    elif status == 404:
        friendly = f"Model {model} tidak tersedia di katalog VPS Murah."
    elif status in (401, 403):
        friendly = "API key VPS Murah ditolak; periksa key di dashboard VPS Murah."
    elif status == 429:
        friendly = "Provider membatasi laju permintaan (rate limit)."
    else:
        friendly = f"Provider membalas HTTP {status}."
    return None, {"model": model, "status": status,
                  "error": friendly + (f" ({err[:160]})" if err else "")}


def extract_json(text):
    m = re.search(r"\{.*\}", text, re.S)
    if not m:
        return None
    try:
        return json.loads(m.group(0))
    except Exception:
        return None


def save_research_ideas(job, ideas):
    """Simpan ide riset ke content_items; kembalikan id yang benar-benar tersimpan."""
    saved = []
    for idea in ideas[:5]:
        if not isinstance(idea, dict) or not str(idea.get("title", "")).strip():
            continue
        tags = [t for t in idea.get("tags", []) if isinstance(t, str)]
        row = {
            "user_id": job["user_id"],
            "title": str(idea["title"]).strip()[:200],
            "description": str(idea.get("description", "")) or None,
            "content_type": "video",
            "status": "draft",
            "visibility": "private",
            "tags": sorted(set(tags + ["ide-riset"])),
        }
        try:
            _, rows = queue.api("POST", CONTENT_BASE, row, prefer="return=representation")
            if rows:
                saved.append(rows[0]["id"])
        except SystemExit:
            break
    return saved


APPROVALS_BASE = f"https://{queue.HOST}/rest/v1/agent_approvals"
JOBS_BASE = queue.BASE


def save_approval_draft(job, feature, result_text, provider_meta):
    """Draft naskah/Shorts dari card Trending -> agent_approvals pending."""
    try:
        _, existing = queue.api(
            "GET",
            f"{APPROVALS_BASE}?select=id&user_id=eq.{job['user_id']}"
            f"&provider->>job_id=eq.{job['id']}")
        if existing:
            return existing[0]["id"]
    except SystemExit:
        pass
    title, suggested, body_lines = "", None, []
    for line in result_text.strip().splitlines():
        tm = re.match(r"^\s*JUDUL\s*:\s*(.+?)\s*$", line, re.I) if not title and not body_lines else None
        if tm:
            title = tm.group(1).strip(' "\u201c\u201d')
            continue
        um = re.match(r"^\s*USULAN[ _]JAM\s*:\s*(\d{1,2})[.:](\d{2})\s*(WIB)?\s*$", line, re.I) if not suggested and not body_lines else None
        if um and int(um.group(1)) <= 23 and int(um.group(2)) <= 59:
            from datetime import datetime, timedelta, timezone
            wib = timezone(timedelta(hours=7))
            now_wib = datetime.now(wib)
            cand = now_wib.replace(hour=int(um.group(1)), minute=int(um.group(2)),
                                   second=0, microsecond=0)
            if cand <= now_wib:
                cand += timedelta(days=1)
            suggested = cand.astimezone(timezone.utc).isoformat()
            continue
        body_lines.append(line)
    fallback = "Rencana Shorts dari tren" if feature == "research-shorts" else "Naskah dari tren"
    row = {
        "user_id": job["user_id"], "agent_id": None, "agent_run_id": None,
        "preset_key": feature, "title": (title or fallback)[:300],
        "body": "\n".join(body_lines).strip() or result_text.strip(),
        "suggested_publish_at": suggested, "status": "pending",
        "provider": {**provider_meta, "job_id": job["id"], "feature": feature,
                     "source": "trending-card"},
    }
    try:
        _, rows = queue.api("POST", APPROVALS_BASE, row, prefer="return=representation")
        return rows[0]["id"] if rows else None
    except SystemExit:
        return None


def enqueue_thumbnail_render(job, hook_text, title):
    row = {
        "user_id": job["user_id"], "kind": "chat",
        "prompt": (f'Render thumbnail 1280x720 orisinal untuk video berjudul "{title}" '
                   f'dengan teks hook besar "{hook_text}". Latar gradien + teks hook, '
                   "simpan ke Saved Thumbnails + Asset Library. Ini render lokal "
                   "worker server, bukan AI image generator; jangan mengarang skor CTR."),
        "params": {"feature": "thumbnail-generate", "title": title,
                   "hook_text": hook_text, "source": "trending-card",
                   "parent_job_id": job["id"],
                   "save_to": {"table": "assets", "type": "image",
                               "category": "thumbnails", "storage_bucket": "assets",
                               "metadata_source": "thumbnail-generate"}},
        "status": "pending",
    }
    try:
        _, rows = queue.api("POST", JOBS_BASE, row, prefer="return=representation")
        return rows[0]["id"] if rows else None
    except SystemExit:
        return None


def main():
    if len(sys.argv) != 2:
        print("Usage: text-provider-worker.py <job-id>", file=sys.stderr)
        return 1
    job_id = sys.argv[1]
    _, rows = queue.api(
        "GET", f"{queue.BASE}?select=id,kind,prompt,params,status,user_id&id=eq.{job_id}")
    if not rows:
        print(json.dumps({"ok": False, "error": "job tidak ditemukan"}))
        return 1
    job = rows[0]
    # Guard kunci per member: key Muse di script ini milik pemilik.
    try:
        _, key_rows = queue.api(
            "GET",
            f"https://{queue.HOST}/rest/v1/text_model_keys"
            f"?select=updated_by&provider=eq.vpsmurah&user_id=eq.{job['user_id']}")
        owner_email = (key_rows[0].get("updated_by") or "") if key_rows else ""
        _, admin_rows = queue.api(
            "GET",
            f"https://{queue.HOST}/rest/v1/landing_editors"
            f"?select=email&email=eq.{owner_email}") if owner_email else (None, [])
    except SystemExit:
        admin_rows = []
    if not admin_rows:
        print(json.dumps({"ok": False, "blocked": "no_own_text_key",
                          "error": "Job bukan milik pemilik CreatorOS; member "
                                   "memakai API key/saldo VPS Murah miliknya "
                                   "sendiri lewat worker server."},
                         ensure_ascii=False))
        return 1
    params = job.get("params") or {}
    feature = params.get("feature") or ""
    if feature in NON_TEXT_FEATURES or params.get("storage_path"):
        print(json.dumps({"ok": False, "skip": "bukan job teks provider",
                          "feature": feature}))
        return 1

    # Klaim atomik pending -> in_progress.
    _, claimed = queue.api(
        "PATCH", f"{queue.BASE}?id=eq.{job_id}&status=eq.pending",
        {"status": "in_progress", "started_at": queue.now(), "error_message": None},
        prefer="return=representation")
    if not claimed:
        print(json.dumps({"ok": False, "skip": "sudah diklaim pekerja lain"}))
        return 2
    job = claimed[0]
    params = job.get("params") or {}

    tier, chain, max_tokens = routing_for(job)
    prompt = job["prompt"] or ""
    truncated = len(prompt) > MAX_PROMPT_CHARS
    if truncated:
        prompt = prompt[:MAX_PROMPT_CHARS] + "\n\n[Prompt dipotong worker agar hemat token.]"
    system = SYSTEM_BASE
    if feature == "research-ideas":
        system += (
            " Akhiri jawaban dengan SATU blok JSON persis bentuk "
            '{"ideas":[{"title":"...","description":"...","tags":["..."]}]} '
            "berisi ide-ide yang sama dengan ringkasanmu."
        )
    elif feature == "publishing-optimize":
        system += (
            " Akhiri jawaban dengan SATU blok JSON persis bentuk "
            '{"title":"...","description":"...","tags":["..."],"hashtags":["#..."]} '
            "berisi usulan judul, deskripsi, tag, dan hashtag yang sama dengan ringkasanmu."
        )
    elif feature == "video-editor-ai-suggest":
        system += (
            " Akhiri jawaban dengan SATU blok JSON persis bentuk "
            '{"ringkasan":"...","urutan":[1,2],"trim_saran":[{"klip":1,"awal":0,"akhir":10,"alasan":"..."}],"judul":["...","...","..."],"hook":"...","caption":"...","teks_thumbnail":"..."} '
            "berisi saran edit yang sama dengan ringkasanmu. Kamu hanya membaca metadata klip, bukan menonton videonya."
        )
    elif feature == "research-thumbnail":
        system += (
            " Akhiri jawaban dengan SATU blok JSON persis bentuk "
            '{"concepts":[{"hook_text":"...","visual":"...","warna":"...","alasan":"..."}],'
            '"best_hook_text":"...","best_title":"..."} '
            "berisi konsep thumbnail yang sama dengan ringkasanmu."
        )
    elif feature == "research-hook":
        system += (
            " Akhiri jawaban dengan SATU blok JSON persis bentuk "
            '{"hooks":[{"title":"...","description":"...","tags":["..."]}]} '
            "berisi hook-hook yang sama dengan daftarmu."
        )

    attempts = []
    result_text = usage = used_model = None
    for model in chain:
        got, attempt = call_model(model, prompt, system, max_tokens)
        if got:
            result_text, usage = got
            used_model = model
            attempts.append({"model": model, "status": 200})
            break
        attempts.append(attempt)

    if not result_text:
        # Fallback jujur ke antrean Muse: job kembali pending, ditandai
        # agar pengecek antrean mengerjakannya sendiri, bukan memutar
        # provider lagi tanpa henti.
        last = attempts[-1]["error"] if attempts else "Provider tidak menjawab."
        new_params = {
            **params,
            "provider_fallback": "muse",
            "provider_error": last,
            "provider_attempts": attempts,
        }
        queue.api("PATCH", f"{queue.BASE}?id=eq.{job_id}&status=eq.in_progress",
                  {"status": "pending", "params": new_params, "started_at": None},
                  prefer="return=representation")
        print(json.dumps({"ok": False, "fallback": "muse", "job_id": job_id,
                          "attempts": attempts,
                          "message": f"Provider VPS Murah gagal ({last}) "
                                     "Job dikembalikan ke antrean Muse."},
                         ensure_ascii=False, indent=2))
        return 3

    result = {
        "provider": {
            "provider": "vpsmurah",
            "label": "VPS Murah",
            "model": used_model,
            "tier": tier,
            "usage": usage,
            "attempts": attempts,
            "max_tokens": max_tokens,
            "prompt_truncated": truncated,
        }
    }
    if feature == "publishing-optimize":
        parsed = extract_json(result_text) or {}
        result["optimization"] = {
            "title": str(parsed.get("title") or "")[:100],
            "description": str(parsed.get("description") or ""),
            "tags": [str(t) for t in parsed.get("tags", []) if str(t).strip()][:15] if isinstance(parsed.get("tags"), list) else [],
            "hashtags": [str(t) for t in parsed.get("hashtags", []) if str(t).strip()][:10] if isinstance(parsed.get("hashtags"), list) else [],
        }
    if feature == "video-editor-ai-suggest":
        parsed = extract_json(result_text) or {}
        def _num(v):
            try:
                return float(v)
            except (TypeError, ValueError):
                return None
        trims = []
        for t in (parsed.get("trim_saran") or [])[:20]:
            if isinstance(t, dict) and None not in (_num(t.get("klip")), _num(t.get("awal")), _num(t.get("akhir"))):
                trims.append({"klip": _num(t.get("klip")), "awal": _num(t.get("awal")),
                              "akhir": _num(t.get("akhir")), "alasan": str(t.get("alasan") or "")})
        result["ai_edit_suggestion"] = {
            "ringkasan": str(parsed.get("ringkasan") or ""),
            "urutan": [n for n in (_num(v) for v in (parsed.get("urutan") or [])[:20]) if n is not None],
            "trim_saran": trims,
            "judul": [str(t) for t in (parsed.get("judul") or []) if str(t).strip()][:3],
            "hook": str(parsed.get("hook") or ""),
            "caption": str(parsed.get("caption") or ""),
            "teks_thumbnail": str(parsed.get("teks_thumbnail") or ""),
        }
    if feature in ("research-script", "research-shorts"):
        result["approval_id"] = save_approval_draft(
            job, feature, result_text, result["provider"])
    if feature == "research-thumbnail":
        parsed = extract_json(result_text) or {}
        concepts = parsed.get("concepts") if isinstance(parsed.get("concepts"), list) else []
        result["thumbnail_concepts"] = concepts
        hook_text = str(parsed.get("best_hook_text") or "").strip() or (
            str(concepts[0].get("hook_text") or "").strip()
            if concepts and isinstance(concepts[0], dict) else "")
        title = str(parsed.get("best_title") or "").strip() or "Video Pridev"
        if hook_text:
            result["thumbnail_job_id"] = enqueue_thumbnail_render(job, hook_text, title)
    if feature in ("research-ideas", "research-hook"):
        parsed = extract_json(result_text) or {}
        key = "ideas" if feature == "research-ideas" else "hooks"
        entries = parsed.get(key) if isinstance(parsed.get(key), list) else []
        result[key] = entries
        if feature == "research-ideas":
            result["saved_content_ids"] = save_research_ideas(job, entries)

    queue.api("PATCH", f"{queue.BASE}?id=eq.{job_id}&status=eq.in_progress",
              {"status": "done", "result_text": result_text, "result": result,
               "error_message": None, "completed_at": queue.now()},
              prefer="return=representation")
    print(json.dumps({"ok": True, "job_id": job_id, "provider": "vpsmurah",
                      "model": used_model, "tier": tier, "usage": usage,
                      "attempts": attempts,
                      "result_preview": result_text[:300]},
                     ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
