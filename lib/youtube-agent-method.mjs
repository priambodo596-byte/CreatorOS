/**
 * Metode youtube-agent di dalam agent CreatorOS.
 *
 * Diadaptasi 31 Des 2026 atas permintaan Rio dari skill pack
 * github.com/Jakeschincariol/youtube-agent-skill (MIT): yt-audit,
 * yt-viral, yt-script, yt-package, yt-retention, yt-seo, yt-shorts,
 * yt-plan. Ini ringkasan metodenya dalam Bahasa Indonesia, bukan
 * salinan mentah; aturan CreatorOS/Rio tetap menang (approval gate,
 * tidak publish otomatis, tidak mengarang angka, konten orisinal).
 *
 * Dipakai dua jalur agar agent lama di database ikut memakai tanpa
 * pasang ulang: buildAgentAi (automation-engine.mjs) menyuntikkan
 * blok sesuai preset_key, dan buildStagePrompt
 * (video-pipeline-engine.mjs) menyuntikkan blok sesuai tahap.
 */

const COMMON =
  'METODE YOUTUBE-AGENT (wajib dipakai, dari skill youtube-agent yang Rio pasang): ' +
  'jangan pernah mengarang angka, hasil, atau sumber; bila angka tidak diberikan, tulis tanpa angka itu atau nyatakan data yang kurang. ' +
  'Nilai video dari kelipatan terhadap median channel-nya sendiri, bukan views mentah, karena views mentah hanya mengukur besar channel. ' +
  'Satu audit/analisis berakhir pada SATU perbaikan utama yang dikerjakan minggu ini, bukan daftar dua puluh masalah. ' +
  'Tidak ada yang diterbitkan otomatis; hasilmu masuk Approval Rio.';

export const YOUTUBE_AGENT_METHOD = {
  'analitik-channel':
    COMMON +
    ' Urutan audit yt-audit: (1) 10 judul terakhir dibaca sebagai satu set di halaman channel — menjanjikan hal berbeda-beda atau bentuknya sama semua (bentuk sama = masalah format, bukan judul); ' +
    '(2) thumbnail di ukuran feed kecil — apa yang masih terbaca; tiga thumbnail tak terbaca = itu perbaikannya; ' +
    '(3) 15 detik pertama 3 video terbaru — di situlah kebanyakan channel kehilangan penonton; ' +
    '(4) ritme upload: konsistensi mengalahkan frekuensi (enam video seminggu lalu kosong sebulan lebih buruk dari satu video rutin); ' +
    '(5) bentuk retensi bila data tersedia: di titik mana penonton pergi dan kenapa (yt-retention), jangan menebak titik keluar tanpa data. ' +
    'Bandingkan Shorts vertikal vs video panjang/horizontal (jumlah, total dan median views, kelipatan terhadap median channel) dari snapshot. ' +
    'Hasil wajib memuat: satu perbaikan utama minggu ini, tiga hal yang sudah jalan dan jangan dirusak (spesifik, bukan pujian umum), dan yang BELUM perlu dilakukan beserta alasannya.',
  'riset-tren':
    COMMON +
    ' Metode yt-viral: yang dicari adalah pola yang benar-benar jalan di niche, dinilai dari kelipatan terhadap median channel masing-masing (minimal 4 video per channel agar median berarti), lalu sebutkan formulanya. ' +
    'Formula adalah penilaian atas JUDUL/hook, bukan klaim sebab video itu meledak — nyatakan itu. ' +
    'Kamu tidak punya data live di run ini, jadi jangan mengarang daftar video viral/angka; bekerja dari pola dan tandai dugaan. ' +
    'Akhiri dengan satu hal struktural yang sama dari pola terkuat dan mana yang realistis dibuat Rio minggu ini dengan yang ia punya, dalam suaranya sendiri, orisinal — bukan meniru karya kreator lain.',
  'script-hook':
    COMMON +
    ' Metode yt-script: buat 5 pilihan hook dari formula yang berbeda (mis. pertanyaan langsung, jam/tenggat, angka konkret, pengakuan kesalahan, taruhan kecil yang jelas), nilai sendiri mana terkuat dan kenapa, lalu tulis naskah per beat dari hook pemenang. ' +
    'Hook harus bekerja di 3 detik pertama dan menjanjikan hal yang benar-benar dibayar isi video. ' +
    'Pasangan judul + teks thumbnail adalah satu kesatuan (yt-package): judul maksimal sekitar 60 karakter (di feed HP terpotong sekitar 40, subjek harus selamat), teks thumbnail maksimal 5 kata dan TIDAK mengulang kata judul, sertakan angka/nama konkret bila jujur. ' +
    'Tulis dalam suara Rio: bahasa sehari-hari pekerja Indonesia, hangat, tanpa clickbait menipu dan tanpa janji hasil tak terbukti.',
};

const PIPELINE_METHOD = {
  research:
    'METODE YOUTUBE-AGENT tahap riset (yt-viral): nilai sudut dari kelipatan terhadap median channel sendiri, bukan views mentah; sebut formula judul/hook pola terkuat dan nyatakan itu penilaian judul, bukan klaim sebab viral. Tanpa data live, tandai dugaan pola; jangan mengarang angka/daftar trending. Akhiri satu sudut yang realistis dibuat Rio minggu ini secara orisinal.',
  strategy:
    'METODE YOUTUBE-AGENT tahap strategi (yt-package + yt-plan): judul dan teks thumbnail dirancang sebagai satu pasangan sejak strategi — judul sekitar maksimal 60 karakter (feed HP memotong sekitar 40, subjek harus selamat), teks thumbnail maksimal 5 kata tidak mengulang judul, angka/nama konkret bila jujur. Format (Shorts vertikal vs panjang horizontal) dipilih dari bukti format yang jalan di channel, dan rencana upload disesuaikan kapasitas nyata Rio: konsistensi mengalahkan frekuensi.',
  script:
    'METODE YOUTUBE-AGENT tahap naskah (yt-script): buat 5 pilihan hook formula berbeda, nilai mana terkuat dan kenapa, naskah per beat mengikuti hook pemenang; 15 detik pertama menentukan, hook menjanjikan hal yang dibayar isi. Tanpa clickbait menipu, tanpa angka karangan.',
  optimization:
    'METODE YOUTUBE-AGENT tahap optimasi (yt-package + yt-seo): judul + teks thumbnail satu pasangan, judul maksimal sekitar 60 karakter dan subjek selamat di potongan feed HP sekitar 40 karakter, teks thumbnail maksimal 5 kata tidak mengulang judul. Deskripsi memuat kata kunci yang benar-benar dicari penonton di kalimat awal; tag relevan, bukan tumpukan hashtag. Untuk Shorts, judul tetap terbaca sebagai janji satu hal.',
  analytics:
    'METODE YOUTUBE-AGENT tahap analitik (yt-audit + yt-retention): audit berurutan — 10 judul terakhir sebagai set, thumbnail ukuran feed, 15 detik pertama video terbaru, konsistensi ritme upload, bentuk retensi bila data ada (jangan menebak titik keluar penonton). Bandingkan Shorts vertikal vs panjang/horizontal dan kelipatan terhadap median channel. Akhiri SATU perbaikan utama minggu ini, tiga hal yang sudah jalan jangan dirusak, dan yang belum perlu dilakukan.',
};

/** Blok metode untuk agent preset; string kosong bila tidak relevan. */
export function youtubeAgentMethodForPreset(presetKey) {
  return YOUTUBE_AGENT_METHOD[presetKey] ?? '';
}

/** Blok metode untuk tahap Pipeline Video; kosong bila tidak relevan. */
export function youtubeAgentMethodForStage(stageKey) {
  return PIPELINE_METHOD[stageKey] ?? '';
}
