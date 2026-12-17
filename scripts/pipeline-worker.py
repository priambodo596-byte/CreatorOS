#!/usr/bin/env python3
"""Sinkronisasi Pipeline Video CreatorOS dengan antrean ai_studio_jobs.

Dijalankan pengecek antrean Muse (±2 menit) setelah job teks provider
selesai: tahap yang job-nya done ditulis hasilnya; tahap gerbang (3, 7)
berhenti di waiting_approval menunggu Rio; tahap lain otomatis
mengantrekan tahap berikutnya (prompt dibangun lib/video-pipeline-
engine.mjs lewat node, sama persis dengan UI). Tahap 8 publishing tidak
pernah dijalankan worker ini — publish hanya setelah approval final Rio
lewat Upload Center/jalur platform yang ada.

Usage: python3 scripts/pipeline-worker.py
Exit 0 selalu bila sinkronisasi jalan; JSON ringkasan ke stdout.
"""
import json
import os
import subprocess
import sys

sys.path.insert(
    0, os.path.expanduser("~/workspace/custom-connectors/custom.supabase-creatoros/bin")
)
import ai_studio_jobs as queue  # noqa: E402

ROOT = os.path.expanduser("~/workspace/creatoros")
PIPELINES = f"https://{queue.HOST}/rest/v1/video_pipelines"
STAGES = f"https://{queue.HOST}/rest/v1/video_pipeline_stages"
GATE_STAGES = {3, 7}
TIER_MODELS = {
    "murah": ["deepseek-v3", "qwen3-flash", "gpt-4o-mini", "sonnet-55"],
    "kualitas": ["sonnet-55", "gpt-6-sol", "gemini-38", "deepseek-v3"],
    "premium": ["opus-5", "sonnet-55"],
}
STAGE_TIER = {1: "kualitas", 2: "kualitas", 3: "kualitas", 4: "murah",
              5: "murah", 6: "kualitas", 7: "murah", 9: "kualitas"}


def build_prompt(stage_no, pipeline, previous):
    ctx = {
        "idea": pipeline["idea"],
        "notes": pipeline.get("notes") or "",
        "format": pipeline.get("format") or "",
        "platforms": pipeline.get("platforms") or [],
        "previous": previous,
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


def enqueue_next(pipeline, stage_no):
    _, stages = queue.api(
        "GET", f"{STAGES}?select=*&pipeline_id=eq.{pipeline['id']}&order=stage_no.asc")
    previous = [
        {"no": s["stage_no"], "title": s["title"], "result": s["result_text"]}
        for s in stages if s["stage_no"] < stage_no and s.get("result_text")
    ]
    prompt = build_prompt(stage_no, pipeline, previous)
    tier = STAGE_TIER[stage_no]
    params = {
        "feature": "pipeline-video",
        "pipeline_id": pipeline["id"],
        "pipeline_stage": stage_no,
        "provider": "vpsmurah",
        "tier": tier,
        "model_chain": TIER_MODELS[tier],
        "max_tokens": 2500 if tier == "kualitas" else 1500,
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
    return job["id"]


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
        # job done
        provider = (job.get("result") or {}).get("provider") or {}
        gate = stage["stage_no"] in GATE_STAGES
        queue.api("PATCH", f"{STAGES}?id=eq.{stage['id']}",
                  {"status": "waiting_approval" if gate else "done",
                   "result_text": job.get("result_text"),
                   "provider": provider, "error_message": None},
                  prefer="return=representation")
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
            actions.append({"pipeline": pipeline["id"], "stage": 9, "action": "done"})
        elif stage["stage_no"] < 7:
            job_id = enqueue_next(pipeline, stage["stage_no"] + 1)
            actions.append({"pipeline": pipeline["id"], "stage": stage["stage_no"],
                            "action": "advanced", "next_stage": stage["stage_no"] + 1,
                            "job_id": job_id})
    print(json.dumps({"ok": True, "actions": actions}, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
