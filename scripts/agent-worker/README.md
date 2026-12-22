# Worker agen CreatorOS selalu-nyala (VPS Rio)

Container `creatoros-agent-worker` di VPS Rio menjalankan loop agen tiap
±15 detik, supaya "Video baru" tidak lagi menunggu pengecek antrean Muse
(±2 menit). Isi satu siklus (`loop.py`, berurutan, tiap langkah timeout
sendiri dan error tidak mematikan loop):

1. Heartbeat upsert `agent_worker_status` id=1 (thread terpisah tiap 30
   detik, `detail` berisi langkah terakhir + ringkasan hasil).
2. `POST /functions/v1/agent-worker {action:"processTextJobs",limit:3}` —
   job teks provider.
3. `node scripts/automation-worker.mjs run` — agen terjadwal, otomatisasi
   email, draft approval.
4. `python3 scripts/pipeline-worker.py` — tahap Pipeline Video + render
   MP4 2D (`pipeline-render.py`: ffmpeg + Pillow + gTTS/edge-tts).
   `python3 scripts/preview-proxy-worker.py` — preview ringan video chunked.
   `python3 scripts/video-clipper.py` — AI Clipper (deteksi momen scene-cut
   + energi audio, klip vertikal 9:16 MP4 dari video milik pengguna).
   `python3 scripts/video-worker.py` (tanpa argumen) — ekspor timeline
   Video Editor (trim + gabung klip jadi MP4, maks 2 job/siklus).
5. `POST /functions/v1/owner-users {action:"processNotifications"}` —
   email pemberitahuan pendaftar baru.

Worker tidak pernah menerbitkan konten dan tidak generate video berbayar;
gerbang approval Rio tetap berlaku. Bila Edge Function `agent-worker` atau
tabel `agent_worker_status` belum ada, langkah itu dicatat gagal di log dan
loop lanjut.

## Kredensial

Dari environment saja (`supabase_api.py`), tanpa surrogate Muse:
`SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`.
Di VPS ketiganya ada di `/opt/creatoros/worker/.env` (chmod 600, tidak
masuk repo). `pipeline-worker.py`/`pipeline-render.py` memakai env ini bila
`SUPABASE_SERVICE_ROLE_KEY` ada, dan jatuh ke connector Muse bila tidak —
jadi pengecek Muse tetap bisa jadi cadangan.

## Pasang / perbarui di VPS

Folder rakitan `/opt/creatoros/worker/` berisi `Dockerfile`, `compose.yaml`,
`.env`, dan `app/` (subset repo). Dari mesin Muse (SSH lewat
ProxyCommand `~/workspace/creatoros-server/proxy-connect.py`):

```bash
# subset yang dibutuhkan worker
rsync -a scripts/automation-worker.mjs scripts/pipeline-worker.py \
  scripts/pipeline-render.py scripts/kids_song.py \
  scripts/preview-proxy-worker.py scripts/video-clipper.py \
  scripts/video-worker.py \
  root@191.222.39.22:/opt/creatoros/worker/app/scripts/
rsync -a scripts/agent-worker/supabase_api.py scripts/agent-worker/loop.py \
  root@191.222.39.22:/opt/creatoros/worker/app/scripts/agent-worker/
rsync -a lib/automation-engine.mjs lib/agent-orchestration.mjs \
  lib/video-pipeline-engine.mjs lib/video-standard.mjs lib/video-models.mjs \
  root@191.222.39.22:/opt/creatoros/worker/app/lib/
rsync -a scripts/agent-worker/Dockerfile scripts/agent-worker/compose.yaml \
  root@191.222.39.22:/opt/creatoros/worker/
ssh root@191.222.39.22 'cd /opt/creatoros/worker && docker compose up -d --build'
```

Batas container: memori 1 GB, CPU 1.5 (VPS 4 GB/2 vCPU berbagi Coolify +
mail + web), restart `unless-stopped`, log json-file maks 10 MB × 3.

## Operasi

```bash
ssh root@191.222.39.22 'docker ps --filter name=creatoros-agent-worker'
ssh root@191.222.39.22 'docker logs -f --tail 50 creatoros-agent-worker'
ssh root@191.222.39.22 'cd /opt/creatoros/worker && docker compose restart'
```
