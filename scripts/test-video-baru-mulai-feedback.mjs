// Regresi bug 28 Des 2026: Video baru platform hanya TikTok, klik
// Mulai "tidak ada reaksi apa pun". Akar: (1) toast useToast (Radix)
// tidak pernah tampil karena layout hanya memasang Sonner, (2) tombol
// Mulai dimatikan diam-diam saat isian belum lengkap.
import assert from 'node:assert';
import { readFileSync } from 'node:fs';

const layout = readFileSync('app/layout.tsx', 'utf8');
assert.match(layout, /RadixToaster/, 'layout harus memasang viewport useToast (Radix)');

const dialog = readFileSync('components/dashboard/new-video-idea-dialog.tsx', 'utf8');
assert.doesNotMatch(dialog, /disabled=\{busy \|\| !canStart\}/, 'tombol Mulai tidak boleh mati diam-diam');
assert.match(dialog, /Belum bisa mulai: isi dulu/, 'klik Mulai belum lengkap harus memberi pesan jelas');
assert.match(dialog, /role="alert"/, 'error harus tampil inline di dialog');
assert.match(dialog, /platform tujuan \(pilih minimal satu\)/, 'platform kosong harus dijelaskan, bukan diganti diam-diam');

const pipeline = readFileSync('app/dashboard/automation/pipeline/page.tsx', 'utf8');
assert.doesNotMatch(pipeline, /disabled=\{busy \|\| !idea\.trim\(\)\}/, 'tombol Mulai pipeline tidak boleh mati diam-diam');
assert.match(pipeline, /Belum bisa mulai: isi dulu/, 'form pipeline harus memberi pesan jelas');

console.log('test-video-baru-mulai-feedback: OK');
