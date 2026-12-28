/**
 * STANDAR VIDEO BERSAMA CreatorOS — satu sumber aturan untuk semua jalur:
 * preset agen, Pipeline Video, dialog Video baru, AI Studio, Editor/QC,
 * dan gerbang Approval final. Jangan menulis ulang aturan ini per menu;
 * impor dari sini agar tidak ada jalur lama yang menghasilkan slide teks
 * horizontal atau dubbing narator tunggal untuk naskah berdialog.
 * Standar Rio, 18 Des 2026.
 */
export const VIDEO_STANDARD =
  'STANDAR VIDEO CREATOROS (wajib semua jalur): ' +
  '(1) Format mengikat dimensi: vertikal 720x1280, horizontal 1280x720; bawaan Shorts/Reels vertikal. ' +
  '(2) Bila naskah punya tokoh/dialog, karakter adalah animasi vektor 2D yang BERGERAK: badan/kepala bergoyang, mata berkedip, tangan/daun bergerak, karakter aktif bergerak saat dialognya; BUKAN gambar diam yang digeser/zoom, BUKAN slide teks penuh. ' +
  '(3) Mulut karakter membuka-menutup mengikuti amplitudo suara dialognya (lip-sync). ' +
  '(4) Suara MANUSIA DEWASA natural Bahasa Indonesia (edge-tts id-ID-ArdiNeural pria / id-ID-GadisNeural wanita) sesuai pilihan suara Rio di Video baru, TANPA geser pitch yang membuat suara terdengar kartun/anime/binatang; dialog bergantian per karakter, narator hanya bila naskah memang tanpa tokoh. Suara anak hanya bila gaya Lagu Anak dipilih sengaja. ' +
  '(5) Teks di layar hanya subtitle/dialog singkat di balon dialog yang TIDAK menutupi wajah karakter. ' +
  '(6) DILARANG KERAS teks internal tampil di frame: judul prompt/brief (mis. MASTER PRODUCTION PROMPT), label tahap, instruksi agen, format JSON/handoff, dan catatan produksi tidak pernah digambar di video. Judul yang boleh tampil hanya judul publik bersih cerita; bila ide berupa prompt panjang, ambil judul ceritanya saja atau tanpa banner judul sama sekali. ' +
  '(7) Karakter konsisten sesuai spek cerita: nama, warna pakaian, rambut, dan aksesori tiap tokoh sama persis di semua adegan mengikuti spek yang diberikan Rio/naskah, bukan warna acak dari nama dan bukan karakter kotak generik. Latar mengikuti lokasi cerita (mis. hutan/jalan setapak digambar hutan berlapis detail: pohon, daun, jalan tanah, batu), bukan rak/ruang generik yang tidak ada di cerita. ' +
  '(9) Bila Rio mengunggah GAMBAR REFERENSI (mis. gambar buatannya di GPT) di Video baru/Pipeline, gambar itu WAJIB jadi dasar visual adegan: latar dan karakter dari gambar referensi itu sendiri (animasi 2.5D parallax gratis di server: gambar dipotong berlapis latar blur lambat, subjek tengah bernapas-bergoyang, elemen depan bergerak paling cepat berlawanan arah, transisi crossfade mulus antar gambar), bergantian per adegan bila lebih dari satu, balon dialog tidak menutupi wajah, suara berbeda per karakter tetap wajib. BUKAN gerak kamera datar satu gambar. DILARANG menggambar ulang karakter kotak generik bila gambar referensi ada. Jujur: ini 2.5D parallax, mulut karakter di gambar tidak lip-sync persis dialog dan bukan animasi karakter penuh. ' +
  '(8) Jujur soal batas: ini animasi vektor 2D lip-sync amplitudo hasil gambar prosedural gratis, bukan animasi AI fotorealistik dan bukan ilustrasi tangan per frame; arah visualnya ilustrasi detail berlapis, bukan kotak polos.';

export const VIDEO_QC_STANDARD =
  'QC WAJIB MENOLAK dan meminta render ulang bila: dimensi tidak sesuai format terpilih; ' +
  'karakter hanya gambar diam/tidak bergerak; mulut tidak bergerak mengikuti dialog; ' +
  'suara masih narator tunggal padahal naskah berdialog antar tokoh; adegan slide teks penuh; ' +
  'subtitle/balon dialog menutupi wajah karakter; ada teks internal/prompt/brief/label tahap tampil di frame (mis. banner MASTER PRODUCTION PROMPT); ' +
  'warna pakaian/rambut/aksesori karakter tidak sesuai spek cerita atau berubah antaradegan; latar generik tidak sesuai lokasi cerita; ' +
  'ada gambar referensi Rio tetapi renderer menggambar ulang karakter generik/tidak memakai gambar itu; gambar referensi hanya digerakkan kamera datar tanpa metadata gerak lapis 2.5D parallax (parallax_layers>=3 dan amplitudo lapis depan lebih besar dari latar); atau durasi di bawah rentang format terpilih. Hasil seperti itu tidak boleh diteruskan ke Approval final.';

export const VIDEO_FORMATS = [
  'Shorts/Reels vertikal 30-60 detik',
  'Video vertikal 1-3 menit',
  'Video horizontal 3-8 menit',
  'Cerita chat vertikal 45-60 detik',
  'Lagu anak horizontal 2-3 menit',
];

/**
 * GAYA VIDEO bernama. Gaya menentukan standar produksi + QC-nya.
 * - karakter-2d: gaya bawaan, dirender worker vektor 2D CreatorOS.
 * - vegetable-world: contoh Rio 18 Des 2026 (animasi 3D/2D premium
 *   dunia sayuran). Gaya ini WAJIB model video AI dari registry
 *   lib/video-models.mjs; tanpa provider terhubung pipeline berhenti
 *   jujur di tahap produksi, TIDAK turun diam-diam ke vektor 2D.
 */
export const VIDEO_STYLES = [
  {
    id: 'karakter-2d',
    label: 'Karakter 2D bergerak + dialog (bawaan)',
    requiresVideoModel: false,
    format: null,
  },
  {
    id: 'vegetable-world',
    label: 'Vegetable World — animasi premium tanpa dialog (model video AI)',
    requiresVideoModel: true,
    format: 'Video horizontal 3-8 menit',
  },
  {
    id: 'iklan-produk',
    label: 'Iklan Produk — hook, harga/promo, CTA (2D/2.5D gratis)',
    requiresVideoModel: false,
    format: null,
  },
  {
    id: 'lagu-anak-2d',
    label: 'Lagu Anak 2D — karakter konsisten, karaoke, hewan/kendaraan per bait',
    requiresVideoModel: false,
    format: 'Lagu anak horizontal 2-3 menit',
  },
];

export const DEFAULT_VIDEO_STYLE_ID = 'karakter-2d';

/** Pilihan suara manusia dewasa natural (gratis, edge-tts id-ID). */
export const VOICE_CHOICES = [
  { id: 'campuran', label: 'Campuran pria & wanita dewasa (per karakter)' },
  { id: 'pria', label: 'Pria dewasa' },
  { id: 'wanita', label: 'Wanita dewasa' },
  { id: 'pria-santai', label: 'Pria dewasa santai' },
  { id: 'wanita-ceria', label: 'Wanita dewasa ceria' },
  { id: 'pria-semangat', label: 'Pria dewasa semangat' },
];
export function voiceChoiceById(id) {
  return VOICE_CHOICES.find((v) => v.id === id) ?? VOICE_CHOICES[0];
}

export function videoStyleById(id) {
  return VIDEO_STYLES.find((s) => s.id === id) ?? VIDEO_STYLES[0];
}

export const VEGETABLE_WORLD_STANDARD =
  'GAYA VEGETABLE WORLD (contoh Rio, wajib bila gaya ini dipilih): ' +
  'animasi 3D/2D berkualitas tinggi dunia sayuran hidup; karakter utama ' +
  'Brokoli (ceria, pintar), Wortel (lincah, berlari/melompat), Tomat ' +
  '(lucu, ekspresif, jahil), Mentimun (santai, menari), Jagung (percaya ' +
  'diri, aksi lucu), Terong (kreatif, gerakan unik) — desain, warna, ' +
  'wajah, dan ukuran tiap karakter KONSISTEN dari awal sampai akhir, ' +
  'tidak berubah antaradegan. Semua karakter benar-benar bergerak alami: ' +
  'berjalan, berlari, melompat, menari, berputar, berinteraksi; mata ' +
  'berkedip natural; ekspresi berubah mengikuti situasi; tangan/kaki ' +
  'bergerak; BUKAN karakter diam atau sekadar bergoyang, BUKAN kumpulan ' +
  'gambar statis diberi zoom. Alur 5 adegan: taman pagi (kamera bergerak ' +
  'perlahan), perkenalan karakter, interaksi lucu (mengejar kupu-kupu), ' +
  'petualangan mini (buah bercahaya), penutup bahagia menari bersama. ' +
  'Visual premium: warna cerah, pencahayaan indah, bayangan natural, ' +
  'gerakan kamera sinematik, menarik sejak 5 detik pertama, tanpa ' +
  'kekerasan/horor. AUDIO TANPA dialog, voice over, dubbing, narasi, ' +
  'atau nyanyian: hanya musik instrumental ceria + efek suara lingkungan ' +
  '(burung, angin, daun) dan gerakan ringan/komedi. Format 16:9 ' +
  'landscape 1920x1080 (minimal 1280x720), 24-30 fps, target episode ' +
  '3-5 menit yang dirakit dari klip per adegan model video AI terpilih ' +
  'di Pengaturan > Model AI.';

export const VEGETABLE_WORLD_QC_STANDARD =
  'QC GAYA VEGETABLE WORLD WAJIB MENOLAK bila: hasil bukan dari model ' +
  'video AI terpilih (mis. vektor 2D/slide teks); desain karakter ' +
  'berubah antaradegan; karakter diam/hanya bergoyang/tidak berinteraksi; ' +
  'ada dialog, voice over, dubbing, atau narasi; dimensi bukan 16:9 ' +
  'landscape; atau musik/efek suara menutupi adegan.';

/**
 * GAYA LAGU ANAK 2D (keputusan Rio 21 Des 2026): pilot lagu anak
 * orisinal dikerjakan agen CreatorOS dengan brief ketat dan konsisten,
 * bukan meniru karakter/lirik/rekaman channel lain. Struktur boleh
 * mengikuti pola umum lagu anak (bait berulang, satu variabel berganti
 * tiap bait, kejutan/reveal, recap), isinya wajib orisinal.
 */
export const KIDS_SONG_CHARACTERS =
  'Karakter tetap (SAMA PERSIS di semua adegan, wajah/pakaian/warna tidak berubah): ' +
  'Nara — anak perempuan, rambut hitam kuncir dua dengan ikat merah, kaus kuning, celana biru; ' +
  'Bimo — anak laki-laki, topi hijau, kaus oranye, celana cokelat. ' +
  'Jangan menambah tokoh anak lain, jangan mengganti nama/pakaian/warna mereka di tahap mana pun.';

export const KIDS_SONG_STANDARD =
  'GAYA LAGU ANAK 2D (wajib bila gaya ini dipilih): lagu anak ORISINAL ' +
  '(lirik, melodi, karakter buatan sendiri; dilarang menyalin karakter, ' +
  'lirik, atau rekaman channel lain) berdurasi 2-3 menit, horizontal ' +
  '16:9 1280x720, animasi vektor 2D gratis CreatorOS (tanpa model video ' +
  'AI berbayar). ' + KIDS_SONG_CHARACTERS + ' ' +
  'Struktur ketat: 1 bait pembuka + 5 bait hewan/kendaraan (satu variabel ' +
  'berganti tiap bait: nama + bunyinya) + 1 bait recap menyebut semua ' +
  'hewan/kendaraan sebelumnya. Hewan/kendaraan yang boleh dipakai hanya: ' +
  'kucing, sapi, ayam, bebek, kambing, burung, bus, kereta, sepeda, ' +
  'perahu, pesawat, mobil. Tiap bait tepat 4 baris lirik pendek ' +
  '(maksimal 7 kata per baris) dengan format persis: judul bait ' +
  '"## BAIT <nomor> — <NamaHewan/Kendaraan> (<bunyinya>)" lalu baris ' +
  'lirik dalam blockquote: > **Nara:** "..." / > **Bimo:** "..." / ' +
  '> **Semua:** "..." dan baris bunyi hewan/kendaraan > **<Nama>:** "...". ' +
  'Lirik yang ditulis tahap 3 adalah lirik yang dinyanyikan dan yang ' +
  'tampil sebagai karaoke besar di video — tidak boleh berbeda antar ' +
  'tahap. Karakter benar-benar bergerak mengikuti irama: memantul ' +
  '(bounce), tepuk tangan, melambai, mata berkedip, mulut membuka-' +
  'menutup mengikuti suara nyanyian (lip-sync); hewan/kendaraan bait itu ' +
  'tampil dan bergerak di layar sesuai baitnya. Musik orisinal ceria ' +
  'hasil generate sistem, nyanyian per karakter (Nara dan Bimo berbeda ' +
  'pitch), jujur bila vokal masih TTS. Teks di layar hanya lirik karaoke ' +
  'besar di bagian bawah, tidak menutupi karakter.';

export const KIDS_SONG_QC_STANDARD =
  'QC GAYA LAGU ANAK 2D WAJIB MENOLAK dan mengembalikan ke agen bila: ' +
  'karakter Nara/Bimo berubah wajah, pakaian, atau warna antaradegan; ' +
  'hewan/kendaraan di layar tidak sesuai bait yang dinyanyikan; lirik ' +
  'karaoke berbeda dari lirik yang dinyanyikan; bait tidak tepat 4 baris ' +
  'atau variabel bait tidak berganti; durasi di luar 2-3 menit; dimensi ' +
  'bukan 1280x720 horizontal; karakter diam/tidak mengikuti irama; ' +
  'atau ada unsur menyalin karakter/lirik/rekaman channel lain.';

export const PRODUCT_AD_STANDARD =
  'GAYA IKLAN PRODUK (wajib bila gaya ini dipilih): video iklan orisinal ' +
  'dari DATA IKLAN PRODUK formulir Rio (nama produk, harga/promo, keunggulan, ' +
  'target penonton, CTA, foto produk). Data itu fakta dari Rio: JANGAN mengubah ' +
  'nama/harga/CTA, jangan menambah klaim, angka, testimoni, diskon, garansi, ' +
  'atau keunggulan yang tidak ditulis Rio. Struktur wajib: hook masalah/manfaat ' +
  'di 2-3 detik pertama, keunggulan satu per adegan, harga/promo disebut dan ' +
  'tampil sebagai teks besar terbaca di layar, CTA persis dari formulir di ' +
  'adegan terakhir + caption. Bawaan gratis: foto produk Rio (bila ada) jadi ' +
  'dasar visual 2.5D parallax konsisten di semua adegan, tanpa foto memakai ' +
  'karakter 2D bergerak + lip-sync; bukan fotorealistik dan mulut di foto ' +
  'tidak lip-sync. Teks layar hanya nama produk, harga/promo, keunggulan ' +
  'singkat, CTA, dan subtitle/dialog singkat; tidak ada teks internal. ' +
  'Caption wajib disclosure AI dan label iklan; publish Facebook wajib label ' +
  'AI bawaan Facebook (API tidak bisa memasangnya). Jalur model video AI ' +
  'berbayar TIDAK dipakai gaya ini tanpa keputusan Rio dan tetap dibatasi ' +
  'Rp30.000/bulan serta provider terhubung.';

export const PRODUCT_AD_QC_STANDARD =
  'QC GAYA IKLAN PRODUK WAJIB MENOLAK dan meminta render ulang bila: nama ' +
  'produk/harga/promo/CTA di video atau caption berbeda dari DATA IKLAN ' +
  'PRODUK formulir; harga/promo yang diisi tidak tampil terbaca di layar; ' +
  'CTA tidak tampil di adegan terakhir dan caption; ada klaim/angka/testimoni ' +
  'yang tidak ditulis Rio; foto produk ada tetapi tidak dipakai konsisten ' +
  'sebagai dasar visual 2.5D parallax; hook tidak muncul di 2-3 detik ' +
  'pertama; durasi di luar format terpilih; dimensi tidak sesuai orientasi; ' +
  'atau ada teks internal/prompt di frame.';

/** Standar produksi untuk gaya terpilih (dipakai prompt semua tahap). */
export function styleStandard(styleId) {
  const id = videoStyleById(styleId).id;
  if (id === 'vegetable-world') return VEGETABLE_WORLD_STANDARD;
  if (id === 'lagu-anak-2d') return KIDS_SONG_STANDARD;
  if (id === 'iklan-produk') return PRODUCT_AD_STANDARD + ' ' + VIDEO_STANDARD;
  return VIDEO_STANDARD;
}

/** Standar QC untuk gaya terpilih. */
export function styleQcStandard(styleId) {
  const id = videoStyleById(styleId).id;
  if (id === 'vegetable-world') return VEGETABLE_WORLD_QC_STANDARD;
  if (id === 'lagu-anak-2d') return KIDS_SONG_QC_STANDARD;
  if (id === 'iklan-produk') return PRODUCT_AD_QC_STANDARD + ' ' + VIDEO_QC_STANDARD;
  return VIDEO_QC_STANDARD;
}


/** Pola teks internal yang tidak pernah boleh tampil di frame video. */
export const INTERNAL_FRAME_TEXT_PATTERNS = [
  /master\s+production\s+prompt/i,
  /production\s+prompt/i,
  /\bprompt\b/i,
  /role\s+ai\s+agent/i,
  /tahap\s+\d+\s*\/\s*9/i,
  /handoff/i,
  /standar\s+video\s+creatoros/i,
  /catatan\s+kerja/i,
  /paket\s+produksi/i,
];

export function isInternalFrameText(text) {
  const t = String(text ?? '').trim();
  if (!t) return false;
  return INTERNAL_FRAME_TEXT_PATTERNS.some((re) => re.test(t));
}

/**
 * Judul publik bersih dari ide Rio. Ide boleh berupa prompt produksi
 * panjang; yang diambil hanya judul ceritanya (baris "Judul:" atau
 * heading yang bukan label internal), tidak pernah baris prompt-nya.
 * Mengembalikan '' bila tidak ada judul bersih (tanpa banner).
 */
export function cleanPublicTitle(idea) {
  const raw = String(idea ?? '');
  const judul = raw.match(/judul\s*:\s*"?([^"\n.]{3,80})"?/i);
  if (judul && !isInternalFrameText(judul[1])) return judul[1].trim();
  for (const line of raw.split('\n').slice(0, 8)) {
    const t = line.replace(/^#+\s*/, '').replace(/\*+/g, '').trim();
    if (t.length >= 3 && t.length <= 70 && !isInternalFrameText(t) &&
        !/^(2d|3d|animated|animation|movie|film|video|shorts|reels)\b/i.test(t)) {
      // Ide satu baris pendek adalah judul; prompt panjang hanya
      // heading pertamanya yang bersih yang boleh dipakai.
      if (raw.trim().length <= 120 || /^#/.test(line.trim())) return t;
    }
  }
  return raw.trim().length <= 120 ? raw.trim().split('\n')[0].slice(0, 70) : '';
}

/**
 * Metadata render yang membuktikan standar gaya terpilih terpenuhi.
 * Vegetable World hanya lolos bila visual dari model video AI dan
 * audio tanpa dialog; gaya bawaan seperti sebelumnya.
 */
export function renderedVideoMeetsStandard(video, styleId) {
  if (!video) return false;
  // Gerbang keras 22 Des 2026: banner prompt internal di frame
  // (kasus MASTER PRODUCTION PROMPT) tidak pernah lolos Approval.
  if (video.internal_text_on_frame === true) return false;
  if (isInternalFrameText(video.frame_title ?? video.title_on_frame)) return false;
  const visual = String(video.visual_source || '');
  const voice = String(video.voice_source || '');
  // Suara pitch-shift terdengar kartun/anime (protes Rio 28 Des 2026).
  if (voice.includes('pitch-per-karakter')) return false;
  // Klip model video AI yang valid (tanpa dialog/dubbing, musik+SFX)
  // lolos di gaya apa pun. Ini penting untuk klip tes/pilot yang
  // pipeline-nya sempat tercatat gaya bawaan: metadata hasil nyata
  // tidak boleh kalah oleh label gaya yang salah catat.
  const validAiVideo =
    visual.includes('video-ai') &&
    (voice.includes('tanpa-dialog') || voice.includes('musik-sfx'));
  if (videoStyleById(styleId).id === 'vegetable-world') {
    return validAiVideo;
  }
  if (videoStyleById(styleId).id === 'lagu-anak-2d') {
    // Lagu anak wajib render 2D konsisten CreatorOS: karakter sama
    // persis tiap adegan, karaoke sama dengan nyanyian per karakter.
    return (
      visual.includes('lagu-anak') &&
      visual.includes('konsisten') &&
      visual.includes('lipsync') &&
      voice.includes('per-karakter')
    );
  }
  if (videoStyleById(styleId).id === 'iklan-produk') {
    const ad = video.product_ad || {};
    const ampAd = video.parallax_amplitudes_px || {};
    const visualOk =
      visual.includes('iklan-produk') &&
      (Number(video.reference_image_count || 0) > 0
        ? visual.includes('gambar-referensi') &&
          visual.includes('2p5d-parallax') &&
          Number(video.parallax_layers || 0) >= 3 &&
          Number(ampAd.depan || 0) > Number(ampAd.latar || 0)
        : visual.includes('animasi') && visual.includes('lipsync'));
    return Boolean(
      visualOk &&
      ad.name &&
      ad.cta &&
      ad.cta_on_frame === true &&
      (!ad.price_promo || ad.price_on_frame === true) &&
      (voice.includes('per-karakter') || voice.includes('presenter-natural') || voice.includes('natural-tanpa-pitch') || voice === 'tanpa-suara'),
    );
  }
  // Gambar referensi Rio: lolos hanya sebagai animasi 2.5D parallax
  // dengan metadata gerak lapis nyata (bukan gerak kamera datar).
  const amp = video.parallax_amplitudes_px || {};
  const validReferenceParallax =
    visual.includes('gambar-referensi') &&
    visual.includes('2p5d-parallax') &&
    Number(video.parallax_layers || 0) >= 3 &&
    Number(amp.depan || 0) > Number(amp.latar || 0) &&
    (voice.includes('per-karakter') || voice.includes('presenter-natural') || voice.includes('natural-tanpa-pitch') || voice === 'tanpa-suara');
  return (
    validAiVideo ||
    validReferenceParallax ||
    (visual.includes('animasi') &&
      visual.includes('lipsync') &&
      (voice.includes('per-karakter') || voice.includes('presenter-natural') || voice.includes('natural-tanpa-pitch') || voice === 'tanpa-suara'))
  );
}
