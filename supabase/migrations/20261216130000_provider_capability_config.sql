/*
# Lapisan provider: capability/model/config di ai_provider_keys

CreatorOS belum punya provider berbayar terhubung (TTS/transkripsi/gambar/
render). Supaya nanti bisa diisi tanpa mengubah UI fitur, baris kunci di
ai_provider_keys (dibuat 20261216120000) diarahkan per kemampuan:

- capability: 'tts' | 'transcription' | 'image' | 'render' | 'any'
  (NULL = baris lama; lib/providers.ts mengenalinya dari nama provider)
- model: model bawaan provider itu, mis. 'eleven_multilingual_v2',
  'universal-2', 'flux/schnell' (NULL = pakai default katalog di kode)
- base_url: override endpoint bila provider butuh (NULL = bawaan provider)
- config: jsonb bebas per provider (voice id, bahasa, kualitas, dll)

api_key tetap write-only untuk browser (column privileges dari
20261216120000 tidak diubah); kolom baru ini non-rahasia sehingga boleh
dibaca UI untuk menampilkan status jujur "belum terhubung" /
"kunci tersimpan, belum terverifikasi".

Idempotent: ADD COLUMN IF NOT EXISTS, constraint dicek dulu, GRANT aman
diulang. Tidak mengisi kunci apa pun dan tidak mendaftarkan provider.
*/
ALTER TABLE public.ai_provider_keys
  ADD COLUMN IF NOT EXISTS capability text,
  ADD COLUMN IF NOT EXISTS model text,
  ADD COLUMN IF NOT EXISTS base_url text,
  ADD COLUMN IF NOT EXISTS config jsonb NOT NULL DEFAULT '{}'::jsonb;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'ai_provider_keys_capability_check'
      AND conrelid = 'public.ai_provider_keys'::regclass
  ) THEN
    ALTER TABLE public.ai_provider_keys
      ADD CONSTRAINT ai_provider_keys_capability_check
      CHECK (capability IS NULL OR capability IN
        ('tts', 'transcription', 'image', 'render', 'any'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS ai_provider_keys_capability_idx
  ON public.ai_provider_keys (capability, is_active);

-- Kolom konfigurasi non-rahasia: boleh dibaca/ditulis pemilik lewat RLS
-- yang sudah ada. api_key TIDAK termasuk (tetap write-only).
GRANT SELECT (capability, model, base_url, config)
  ON TABLE public.ai_provider_keys TO authenticated;
GRANT INSERT (capability, model, base_url, config)
  ON TABLE public.ai_provider_keys TO authenticated;
GRANT UPDATE (capability, model, base_url, config)
  ON TABLE public.ai_provider_keys TO authenticated;

COMMENT ON COLUMN public.ai_provider_keys.capability IS
  'tts|transcription|image|render|any; NULL = kenali dari nama provider (lib/providers.ts).';
COMMENT ON COLUMN public.ai_provider_keys.model IS
  'Model provider untuk capability ini; NULL = default katalog lib/providers.ts.';
COMMENT ON COLUMN public.ai_provider_keys.config IS
  'Konfigurasi non-rahasia per provider (voice id, bahasa, kualitas). Jangan simpan rahasia di sini; api_key kolomnya sendiri.';
