# Worker agen CreatorOS selalu-nyala untuk VPS Rio.
# Konteks build = folder rakitan di VPS (/opt/creatoros/worker) yang berisi
# Dockerfile + compose.yaml + app/ (subset repo: scripts/ + lib/*.mjs).
# Lihat README.md di folder ini untuk cara merakit & memperbarui.
FROM node:22-bookworm-slim

RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      python3 python3-pip ffmpeg fonts-noto-core ca-certificates \
 && pip3 install --no-cache-dir --break-system-packages \
      pillow gtts edge-tts numpy \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY app /app
RUN chown -R node:node /app

ENV CREATOROS_ROOT=/app \
    CREATOROS_RENDER_DIR=/tmp/creatoros-renders \
    PYTHONUNBUFFERED=1 \
    TZ=Asia/Jakarta

USER node
CMD ["python3", "scripts/agent-worker/loop.py"]
