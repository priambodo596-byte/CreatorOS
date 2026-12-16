import { supabase } from './supabase-client';

/**
 * Lapisan provider CreatorOS (TTS / transkripsi / gambar / render video).
 *
 * Status hari ini, jujur: BELUM ada provider berbayar yang terhubung dan
 * belum ada jalur panggilan API provider di kode. Yang ada adalah
 * konfigurasi yang bisa diisi nanti tanpa mengubah UI fitur:
 *
 *   - Baris di tabel `ai_provider_keys` (Integrations Center) adalah tempat
 *     kunci disimpan; `api_key` write-only untuk browser, tidak pernah
 *     dibaca di sini.
 *   - Migration 20261216130000 menambah kolom `capability`
 *     (tts|transcription|image|render|any), `model`, `base_url`, dan
 *     `config` (jsonb) supaya satu provider bisa diarahkan per kemampuan
 *     dan modelnya diganti tanpa ubah UI.
 *   - Baris lama tanpa `capability` tetap dikenali lewat katalog nama
 *     provider di bawah (mis. provider="elevenlabs" -> tts).
 *
 * Selama belum ada baris aktif yang cocok, fitur berjalan lewat antrean
 * pribadi Muse (ai_studio_jobs) dengan batas sarana mesin Muse yang
 * dinyatakan apa adanya di PROVIDER_CAPABILITIES[].localFallback.
 * Baris kunci yang tersimpan pun BELUM membuktikan API provider bekerja;
 * statusnya "kunci tersimpan, belum terverifikasi" sampai jalur API-nya
 * diimplementasikan dan diuji.
 *
 * Pilihan provider + kisaran harga publik untuk keputusan Rio:
 * docs/providers.md. Tidak ada yang didaftarkan/dibayar dari kode ini.
 */

export type ProviderCapability = 'tts' | 'transcription' | 'image' | 'render';

export interface ProviderCandidate {
  /** Nilai `provider` yang dikenali di ai_provider_keys (huruf kecil). */
  id: string;
  name: string;
  /** Model bawaan yang disarankan bila kolom model kosong. */
  defaultModel: string;
  /** Kisaran harga publik (dicek 2026-12-16, lihat docs/providers.md). */
  priceNote: string;
}

export interface CapabilityInfo {
  capability: ProviderCapability;
  label: string;
  candidates: ProviderCandidate[];
  /** Pengganti sementara + batas sarana nyata di mesin Muse. */
  localFallback: string;
}

export const PROVIDER_CAPABILITIES: Record<ProviderCapability, CapabilityInfo> = {
  tts: {
    capability: 'tts',
    label: 'Text-to-Speech (Voice Over)',
    candidates: [
      { id: 'elevenlabs', name: 'ElevenLabs', defaultModel: 'eleven_multilingual_v2', priceNote: 'Starter $6/bln (30rb kredit ≈30 mnt); API $0,04–0,08/1.000 karakter' },
      { id: 'openai', name: 'OpenAI TTS', defaultModel: 'gpt-4o-mini-tts', priceNote: '≈$0,015/mnt audio (token); tts-1 $15/1jt karakter — model lama dijadwalkan mati 2027-01-06' },
      { id: 'deepgram', name: 'Deepgram Aura', defaultModel: 'aura-2', priceNote: '$0,015–0,045/1.000 karakter, pay-as-you-go' },
    ],
    // Dicek di mesin Muse 2026-12-16: tidak ada espeak/piper/pyttsx3.
    localFallback:
      'Antrean Muse: naskah + preferensi suara dikerjakan Muse. Mesin Muse tidak punya TTS lokal (tanpa espeak/piper), jadi audio voiceover belum bisa dibuat sampai provider TTS terhubung — Muse hanya bisa menyiapkan/memperbaiki naskah dan memberi saran.',
  },
  transcription: {
    capability: 'transcription',
    label: 'Transkripsi (Subtitles)',
    candidates: [
      { id: 'assemblyai', name: 'AssemblyAI', defaultModel: 'universal-2', priceNote: '$0,15/jam audio (Universal-2, 99 bahasa); $50 kredit gratis' },
      { id: 'deepgram', name: 'Deepgram Nova-3', defaultModel: 'nova-3', priceNote: '$0,0043/mnt file (≈$0,26/jam); $200 kredit gratis' },
      { id: 'openai', name: 'OpenAI Transcribe', defaultModel: 'gpt-transcribe', priceNote: '$0,0045/mnt (≈$0,27/jam)' },
    ],
    // Jalur AssemblyAI sudah terpasang di worker antrean
    // (scripts/transcription-worker.py); yang belum ada hanya API key-nya.
    localFallback:
      'AssemblyAI dipilih Rio dan jalurnya sudah terpasang: job subtitle dari video library diunduh worker Muse, audionya dikirim ke AssemblyAI (Universal-2, bahasa Indonesia), hasilnya transkrip + file SRT/VTT tersimpan di Asset Library. API key AssemblyAI sudah terpasang lewat kartu aman Muse dan terverifikasi 2026-12-16 (transkrip Indonesia nyata + SRT/VTT). Bila key dicabut, job gagal jujur dengan pesan jelas. Mesin Muse tidak punya transkripsi lokal (tanpa Whisper/Vosk) dan tidak mengarang isi ucapan.',
  },
  image: {
    capability: 'image',
    label: 'Generate Gambar (Thumbnail)',
    candidates: [
      { id: 'fal', name: 'fal.ai FLUX', defaultModel: 'flux/schnell', priceNote: '$0,003/MP (schnell) s.d. $0,04/MP (pro), pay-as-you-go' },
      { id: 'replicate', name: 'Replicate FLUX', defaultModel: 'black-forest-labs/flux-schnell', priceNote: '$0,003/gambar (schnell) s.d. $0,04/gambar (pro)' },
      { id: 'openai', name: 'OpenAI GPT Image', defaultModel: 'gpt-image-1-mini', priceNote: '≈$0,005–0,036/gambar 1024px (mini, tergantung kualitas)' },
    ],
    localFallback:
      'Antrean Muse + render lokal nyata: scripts/thumbnail-worker.py membuat thumbnail 1280x720 dengan PIL/ffmpeg (frame video upload atau latar gradien + teks hook) dan menyimpannya otomatis ke Saved Thumbnails/Asset Library. Itu render lokal, bukan AI image generator — tidak ada gambar AI yang dikarang.',
  },
  render: {
    capability: 'render',
    label: 'Render Video',
    candidates: [
      { id: 'shotstack', name: 'Shotstack', defaultModel: 'edit-api', priceNote: 'Pay-as-you-go $10/50 mnt ($0,20/mnt); Starter $39/bln' },
      { id: 'creatomate', name: 'Creatomate', defaultModel: 'renders-api', priceNote: 'Essential $54/bln (2.000 kredit); tanpa pay-as-you-go' },
    ],
    localFallback:
      'Antrean Muse + ffmpeg lokal di mesin Muse (clipper, scene editor, thumbnail). Render template skala besar/parallel belum ada; untuk volume pribadi ffmpeg lokal cukup dan gratis.',
  },
};

export type ProviderStatusKind = 'not_connected' | 'key_stored_unverified';

export interface ProviderStatus {
  capability: ProviderCapability;
  kind: ProviderStatusKind;
  /** Nama provider dari baris konfigurasi, bila ada. */
  provider: string | null;
  model: string | null;
  /** Teks status siap tampil, jujur soal verifikasi. */
  label: string;
  localFallback: string;
}

interface ProviderKeyRow {
  provider: string;
  status: string;
  is_active: boolean;
  capability?: string | null;
  model?: string | null;
}

const ACTIVE_STATUSES = new Set(['configured', 'active', 'connected', 'manual']);

function matchesCapability(row: ProviderKeyRow, capability: ProviderCapability): boolean {
  const cap = (row.capability ?? '').trim().toLowerCase();
  if (cap) return cap === capability || cap === 'any';
  // Baris lama tanpa capability: kenali dari nama provider di katalog.
  const id = (row.provider ?? '').trim().toLowerCase();
  return PROVIDER_CAPABILITIES[capability].candidates.some(
    (c) => c.id === id || id.startsWith(`${c.id}.`) || id.startsWith(`${c.id}-`),
  );
}

/**
 * Baca status provider untuk satu kemampuan dari ai_provider_keys.
 * Tidak pernah memilih kolom api_key. Bila migration capability belum
 * dijalankan, query jatuh ke kolom lama; bila tabel belum ada, statusnya
 * jujur "belum terhubung".
 */
export async function fetchProviderStatus(
  capability: ProviderCapability,
): Promise<ProviderStatus> {
  const info = PROVIDER_CAPABILITIES[capability];
  const base: ProviderStatus = {
    capability,
    kind: 'not_connected',
    provider: null,
    model: null,
    label: `Provider ${info.label} belum terhubung`,
    localFallback: info.localFallback,
  };
  try {
    let rows: ProviderKeyRow[] | null = null;
    const withCapability = await supabase
      .from('ai_provider_keys')
      .select('provider, status, is_active, capability, model')
      .eq('is_active', true);
    if (!withCapability.error) {
      rows = (withCapability.data ?? []) as ProviderKeyRow[];
    } else {
      const legacy = await supabase
        .from('ai_provider_keys')
        .select('provider, status, is_active')
        .eq('is_active', true);
      if (legacy.error) return base;
      rows = (legacy.data ?? []) as ProviderKeyRow[];
    }
    const row = rows.find(
      (r) => ACTIVE_STATUSES.has((r.status ?? '').toLowerCase()) && matchesCapability(r, capability),
    );
    if (!row) {
      // Transkripsi: jalur AssemblyAI di worker sudah nyata; key-nya hidup di
      // koneksi aman Muse (custom.assemblyai), bukan di tabel ini, jadi UI
      // tidak bisa membuktikan key terpasang — status dicek worker saat job
      // berjalan dan job gagal jujur bila key belum ada.
      if (capability === 'transcription') {
        return {
          ...base,
          provider: 'assemblyai',
          model: 'universal-2',
          label:
            'AssemblyAI (Universal-2) — jalur transkripsi sudah terpasang di worker Muse, ' +
            'menunggu API key dimasukkan lewat kartu aman Muse. Status key diverifikasi ' +
            'saat job subtitle berjalan.',
        };
      }
      return base;
    }
    const candidate = info.candidates.find(
      (c) => c.id === (row.provider ?? '').trim().toLowerCase(),
    );
    const model = row.model ?? candidate?.defaultModel ?? null;
    return {
      capability,
      kind: 'key_stored_unverified',
      provider: row.provider,
      model,
      label:
        `Kunci ${candidate?.name ?? row.provider}${model ? ` (${model})` : ''} tersimpan, ` +
        'tapi jalur API-nya belum diimplementasikan/diverifikasi — sementara tetap antrean Muse',
      localFallback: info.localFallback,
    };
  } catch {
    return base;
  }
}

/** Params antrean standar supaya worker/cron tahu kemampuan + fallback-nya. */
export function providerJobParams(capability: ProviderCapability): Record<string, unknown> {
  return {
    provider_capability: capability,
    provider_fallback: 'muse-queue-until-provider-verified',
  };
}
