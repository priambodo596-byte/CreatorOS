import { supabase, supabaseUrl } from './supabase-client';

/**
 * Shared video library context.
 *
 * A video Rio uploads in AI Clipper lands in video_imports + the private
 * "videos" storage bucket. Every other feature (Hook Analyzer, Scene
 * Editor, Analyzer, ...) must pass that same storage context into its
 * queue job, otherwise the worker only receives a file name and cannot
 * look at the actual video. videoJobParams() is the single place that
 * builds that context.
 */

export interface UploadPart {
  path: string;
  size_bytes: number;
  index: number;
}

export interface VideoImportRow {
  id: string;
  source: string;
  name: string;
  url?: string | null;
  thumbnail_url?: string | null;
  duration_seconds?: number | null;
  size_bytes?: number | null;
  video_id?: string | null;
  metadata?: Record<string, unknown> | null;
  created_at?: string;
  storage_path?: string | null;
}

export const VIDEO_IMPORT_COLUMNS =
  'id, source, name, url, thumbnail_url, duration_seconds, size_bytes, video_id, metadata, created_at, storage_path';

export const MAX_UPLOAD_BYTES = 500 * 1024 * 1024;
// Supabase global per-file limit on this project is 50 MiB; chunk above
// 40 MB so every single storage object stays safely under it.
export const CHUNK_THRESHOLD_BYTES = 40 * 1024 * 1024;
export const CHUNK_SIZE_BYTES = 40 * 1024 * 1024;

/** Queue params carrying the real video context for the Muse worker. */
export function videoJobParams(video: VideoImportRow | null): Record<string, unknown> {
  if (!video) return {};
  const chunked = Boolean(video.metadata?.chunked);
  return {
    video_import_id: video.id,
    video_id: video.video_id ?? null,
    youtube_url: video.url ?? null,
    file_name: video.name,
    duration_seconds: video.duration_seconds ?? null,
    size_bytes: video.size_bytes ?? null,
    // Exports registered back into the library live in the public "clips"
    // bucket (metadata.storage_bucket); plain uploads live in "videos".
    storage_bucket: video.storage_path
      ? ((video.metadata?.storage_bucket as string | undefined) ?? 'videos')
      : null,
    storage_path: video.storage_path ?? null,
    rights_confirmed: Boolean(video.metadata?.rights_confirmed),
    ...(chunked
      ? {
          chunked: true,
          manifest_path:
            (video.metadata?.manifest_path as string | undefined) ?? video.storage_path,
          parts: (video.metadata?.parts as UploadPart[] | undefined) ?? [],
        }
      : {}),
  };
}

export function hasStoredFile(video: VideoImportRow | null): boolean {
  return Boolean(video?.storage_path);
}

function uploadBlobWithProgress(
  url: string,
  token: string,
  blob: Blob,
  contentType: string,
  onProgress: (loaded: number) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url);
    xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.setRequestHeader('Content-Type', contentType);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(e.loaded);
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) resolve();
      else reject(new Error(`Upload gagal (HTTP ${xhr.status}): ${xhr.responseText.slice(0, 200)}`));
    };
    xhr.onerror = () => reject(new Error('Upload gagal: koneksi terputus.'));
    xhr.send(blob);
  });
}

async function probeDurationSeconds(file: File): Promise<number> {
  return new Promise((resolve) => {
    const probe = document.createElement('video');
    probe.preload = 'metadata';
    probe.onloadedmetadata = () => {
      URL.revokeObjectURL(probe.src);
      resolve(Math.round(probe.duration) || 0);
    };
    probe.onerror = () => resolve(0);
    probe.src = URL.createObjectURL(file);
  });
}

/**
 * Upload a user-owned video into the shared library (chunked when needed)
 * and return its video_imports row. Used by Scene Editor; AI Clipper keeps
 * its own inline copy of the same flow.
 */
export async function uploadVideoToLibrary(
  file: File,
  onProgress: (percent: number) => void,
): Promise<VideoImportRow> {
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new Error(
      `File terlalu besar: ${(file.size / 1024 / 1024).toFixed(1)} MB, batas ${MAX_UPLOAD_BYTES / 1024 / 1024} MB.`,
    );
  }
  const { data: authData } = await supabase.auth.getUser();
  const userId = authData.user?.id;
  const { data: sessionData } = await supabase.auth.getSession();
  const token = sessionData.session?.access_token;
  if (!userId || !token) throw new Error('Kamu harus login dulu untuk upload.');

  const durationSeconds = await probeDurationSeconds(file);
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]+/g, '-');
  const basePath = `${userId}/${Date.now()}-${safeName}`;
  const chunked = file.size > CHUNK_THRESHOLD_BYTES;
  const parts: UploadPart[] = [];
  let storagePath = basePath;
  try {
    if (!chunked) {
      await uploadBlobWithProgress(
        `${supabaseUrl}/storage/v1/object/videos/${storagePath}`,
        token,
        file,
        file.type || 'video/mp4',
        (loaded) => onProgress(Math.round((loaded / file.size) * 100)),
      );
    } else {
      const totalParts = Math.ceil(file.size / CHUNK_SIZE_BYTES);
      let uploadedBytes = 0;
      for (let i = 0; i < totalParts; i++) {
        const slice = file.slice(i * CHUNK_SIZE_BYTES, Math.min(file.size, (i + 1) * CHUNK_SIZE_BYTES));
        const partPath = `${basePath}.parts/part-${String(i).padStart(4, '0')}`;
        await uploadBlobWithProgress(
          `${supabaseUrl}/storage/v1/object/videos/${partPath}`,
          token,
          slice,
          'video/mp4',
          (loaded) => onProgress(Math.round(((uploadedBytes + loaded) / file.size) * 100)),
        );
        uploadedBytes += slice.size;
        parts.push({ path: partPath, size_bytes: slice.size, index: i });
      }
      storagePath = `${basePath}.parts`;
    }
  } catch (err) {
    const orphans = parts.map((p) => p.path);
    if (orphans.length > 0) {
      await supabase.storage.from('videos').remove(orphans).catch(() => undefined);
    }
    throw err;
  }

  const { data: importRow, error } = await supabase
    .from('video_imports')
    .insert({
      user_id: userId,
      source: 'local',
      name: file.name,
      url: null,
      duration_seconds: durationSeconds,
      size_bytes: file.size,
      storage_path: storagePath,
      metadata: {
        mime_type: file.type,
        rights_confirmed: true,
        ...(chunked ? { chunked: true, manifest_path: null, parts } : {}),
      },
    })
    .select(VIDEO_IMPORT_COLUMNS)
    .single();
  if (error || !importRow) throw new Error(error?.message ?? 'Gagal menyimpan video ke library.');
  return importRow as VideoImportRow;
}
