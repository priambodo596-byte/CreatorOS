/**
 * 20 template email profesional bawaan CreatorOS (data murni, dipakai UI
 * Kotak Email dan script pemasangan server-side
 * scripts/install-email-templates.mjs).
 *
 * Variabel {{nama}} diganti otomatis dari kolom "Nama penerima" saat
 * template dipakai di Kotak Email. Variabel lain (mis. {{brand}},
 * {{tautan}}, {{tanggal}}) sengaja dibiarkan sebagai penanda yang Rio
 * isi/ubah di formulir Tulis sebelum mengirim. {{logo}} diganti
 * server-side oleh Edge Function email-mailbox dengan logo aplikasi
 * yang terkonfigurasi (unggahan Rio atau logo bawaan), dan penanda
 * data-creatoros-template membuat server tidak membungkus ulang
 * header/tanda tangan supaya tidak dobel.
 */

const TEAL = '#0f766e';
const TEAL_DARK = '#134e4a';
const INK = '#111827';
const MUTED = '#6b7280';
const BORDER = '#e5e7eb';
const BG = '#f3f4f6';

function buildHtml({ heading, paragraphs, bullets, cta, closing }) {
  const paras = paragraphs
    .map(
      (p) =>
        `<p style="margin:0 0 14px 0;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.65;color:${INK}">${p}</p>`,
    )
    .join('');
  const list = bullets?.length
    ? `<ul style="margin:0 0 14px 0;padding-left:20px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.65;color:${INK}">` +
      bullets.map((b) => `<li style="margin:0 0 6px 0">${b}</li>`).join('') +
      '</ul>'
    : '';
  const button = cta
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:6px 0 18px 0"><tr>` +
      `<td style="border-radius:10px;background:${TEAL}"><a href="${cta.url}" style="display:inline-block;padding:12px 22px;font-family:Arial,Helvetica,sans-serif;font-size:15px;font-weight:bold;color:#ffffff;text-decoration:none">${cta.label}</a></td>` +
      '</tr></table>'
    : '';
  return (
    `<div data-creatoros-template="1" style="background:${BG};padding:24px 12px">` +
    `<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="border-collapse:collapse;max-width:640px;margin:0 auto;background:#ffffff;border:1px solid ${BORDER};border-radius:16px">` +
    '<tr><td style="padding:28px 28px 8px 28px">' +
    '<table role="presentation" cellpadding="0" cellspacing="0" style="border-collapse:collapse"><tr>' +
    '<td style="vertical-align:middle;padding-right:12px"><img src="{{logo}}" alt="CreatorOS" width="44" height="44" style="display:block;border-radius:10px"></td>' +
    `<td style="vertical-align:middle;font-family:Arial,Helvetica,sans-serif;font-size:20px;font-weight:bold;color:${TEAL_DARK}">CreatorOS</td>` +
    '</tr></table></td></tr>' +
    '<tr><td style="padding:12px 28px 4px 28px">' +
    `<h1 style="margin:0 0 16px 0;font-family:Arial,Helvetica,sans-serif;font-size:22px;line-height:1.3;color:${TEAL_DARK}">${heading}</h1>` +
    paras +
    list +
    button +
    `<p style="margin:0 0 4px 0;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.65;color:${INK}">${closing}</p>` +
    '</td></tr>' +
    '<tr><td style="padding:20px 28px 28px 28px">' +
    `<table role="presentation" cellpadding="0" cellspacing="0" style="border-collapse:collapse;border-top:1px solid ${BORDER};padding-top:16px;width:100%"><tr>` +
    '<td style="vertical-align:top;padding-right:12px"><img src="{{logo}}" alt="CreatorOS" width="40" height="40" style="display:block;border-radius:9px"></td>' +
    `<td style="vertical-align:top;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:1.55;color:#374151">Salam hangat,<br><strong>Tim CreatorOS</strong><br>` +
    `<a href="https://creatoros.biz.id" style="color:${TEAL};text-decoration:none">creatoros.biz.id</a> &middot; ` +
    `<a href="mailto:halo@creatoros.biz.id" style="color:${TEAL};text-decoration:none">halo@creatoros.biz.id</a></td>` +
    '</tr></table>' +
    `<p style="margin:16px 0 0 0;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:1.5;color:${MUTED}">Email ini dikirim dari CreatorOS. Bila Anda merasa tidak berkepentingan, abaikan saja email ini.</p>` +
    '</td></tr></table></div>'
  );
}

function stripTags(html) {
  return html.replace(/<[^>]+>/g, '');
}

function buildText({ heading, paragraphs, bullets, cta, closing }) {
  const lines = [heading, ''];
  for (const p of paragraphs) lines.push(stripTags(p), '');
  if (bullets?.length) {
    for (const b of bullets) lines.push(`- ${stripTags(b)}`);
    lines.push('');
  }
  if (cta) lines.push(`${cta.label}: ${cta.url}`, '');
  lines.push(stripTags(closing), '', '-- ', 'Salam hangat,', 'Tim CreatorOS', 'creatoros.biz.id', 'halo@creatoros.biz.id');
  return lines.join('\n');
}

function template(name, subject, content) {
  return {
    name,
    subject,
    bodyHtml: buildHtml(content),
    bodyText: buildText(content),
  };
}

const SALAM = 'Halo {{nama}},';

export const DEFAULT_EMAIL_TEMPLATES = [
  template('Sambutan Pengguna Baru', 'Selamat datang di CreatorOS, {{nama}}!', {
    heading: 'Selamat datang di CreatorOS',
    paragraphs: [
      SALAM,
      'Terima kasih sudah bergabung dengan <strong>CreatorOS</strong>, workspace untuk mengelola channel dan konten kreator dalam satu tempat. Akun Anda sudah aktif dan siap digunakan.',
      'Sebagai langkah awal, Anda bisa menghubungkan channel YouTube, menyiapkan agen AI konten, dan meninjau hasil kerja agen di menu Approval sebelum diterbitkan.',
    ],
    bullets: ['Hubungkan channel Anda di Pusat Integrasi', 'Atur agen AI siap pakai di menu Agen AI', 'Buat video pertama lewat tombol Video baru'],
    cta: { label: 'Buka CreatorOS', url: 'https://creatoros.biz.id' },
    closing: 'Bila ada pertanyaan, balas saja email ini. Selamat berkarya!',
  }),
  template('Verifikasi Email', 'Verifikasi alamat email Anda di CreatorOS', {
    heading: 'Verifikasi alamat email Anda',
    paragraphs: [
      SALAM,
      'Terima kasih sudah mendaftar di CreatorOS. Untuk mengaktifkan akun Anda sepenuhnya, silakan verifikasi alamat email ini dengan menekan tombol di bawah.',
      'Tautan verifikasi berlaku selama <strong>{{masa_berlaku}}</strong>. Bila Anda tidak merasa mendaftar, abaikan email ini dan tidak ada tindakan yang perlu dilakukan.',
    ],
    cta: { label: 'Verifikasi Email', url: '{{tautan_verifikasi}}' },
    closing: 'Sampai jumpa di dalam CreatorOS.',
  }),
  template('Reset Kata Sandi', 'Atur ulang kata sandi CreatorOS Anda', {
    heading: 'Atur ulang kata sandi',
    paragraphs: [
      SALAM,
      'Kami menerima permintaan untuk mengatur ulang kata sandi akun CreatorOS Anda. Tekan tombol di bawah untuk membuat kata sandi baru.',
      'Tautan ini berlaku selama <strong>{{masa_berlaku}}</strong> dan hanya bisa dipakai satu kali. Bila Anda tidak meminta reset kata sandi, abaikan email ini — kata sandi Anda tidak berubah.',
    ],
    cta: { label: 'Atur Ulang Kata Sandi', url: '{{tautan_reset}}' },
    closing: 'Demi keamanan, jangan bagikan tautan ini kepada siapa pun.',
  }),
  template('Undangan Kolaborasi Kreator', 'Undangan kolaborasi konten untuk {{nama}}', {
    heading: 'Undangan kolaborasi konten',
    paragraphs: [
      SALAM,
      'Perkenalkan, kami dari tim CreatorOS. Kami mengikuti konten Anda dan menilai gaya Anda cocok untuk kolaborasi bertema <strong>{{tema_kolaborasi}}</strong>.',
      'Konsep singkatnya: {{konsep_singkat}}. Kami menyiapkan naskah, produksi, dan jadwal tayang; Anda cukup meninjau dan menyetujui hasil akhirnya sebelum diterbitkan.',
    ],
    bullets: ['Format: {{format_konten}}', 'Perkiraan tayang: {{tanggal_tayang}}', 'Platform: {{platform}}'],
    cta: { label: 'Lihat Detail Kolaborasi', url: '{{tautan_detail}}' },
    closing: 'Bila berkenan, balas email ini untuk mengatur jadwal diskusi singkat. Terima kasih atas waktunya.',
  }),
  template('Penawaran Kerja Sama Brand', 'Penawaran kerja sama {{brand}} x CreatorOS', {
    heading: 'Penawaran kerja sama brand',
    paragraphs: [
      SALAM,
      'Kami dari CreatorOS ingin menawarkan kerja sama promosi untuk <strong>{{brand}}</strong> melalui konten kreator kami di {{platform}}.',
      'Paket yang kami usulkan mencakup {{paket_konten}} dengan jadwal tayang {{jadwal_tayang}}. Seluruh materi akan kami kirimkan untuk persetujuan Anda sebelum diterbitkan, termasuk label konten berbayar sesuai ketentuan platform.',
    ],
    bullets: ['Estimasi jangkauan: {{estimasi_jangkauan}}', 'Nilai investasi: {{nilai_investasi}}', 'Periode kampanye: {{periode}}'],
    cta: { label: 'Unduh Proposal', url: '{{tautan_proposal}}' },
    closing: 'Kami siap menyesuaikan paket dengan kebutuhan dan anggaran {{brand}}. Ditunggu kabar baiknya.',
  }),
  template('Follow-up Penawaran Kerja Sama', 'Menindaklanjuti penawaran kerja sama {{brand}}', {
    heading: 'Menindaklanjuti penawaran kami',
    paragraphs: [
      SALAM,
      'Izin menindaklanjuti email penawaran kerja sama yang kami kirim pada {{tanggal_penawaran}} untuk <strong>{{brand}}</strong>.',
      'Apakah ada hal yang perlu kami jelaskan lebih lanjut, atau paketnya perlu disesuaikan? Kami terbuka untuk menyesuaikan format, jadwal, maupun nilai investasinya.',
    ],
    cta: { label: 'Jadwalkan Diskusi', url: '{{tautan_jadwal}}' },
    closing: 'Terima kasih atas perhatian Anda. Kami menunggu kabar baiknya.',
  }),
  template('Terima Kasih atas Kerja Sama', 'Terima kasih atas kerja samanya, {{nama}}', {
    heading: 'Terima kasih atas kerja samanya',
    paragraphs: [
      SALAM,
      'Terima kasih atas kepercayaan dan kerja sama yang baik selama {{periode_kerja_sama}}. Konten kolaborasi kita sudah tayang dan dapat dilihat pada tautan di bawah.',
      'Kami sangat menghargai masukan Anda untuk kerja sama berikutnya. Semoga hasilnya memuaskan dan kita bisa melanjutkan ke proyek selanjutnya.',
    ],
    cta: { label: 'Lihat Konten Tayang', url: '{{tautan_konten}}' },
    closing: 'Sampai jumpa di kerja sama berikutnya.',
  }),
  template('Konfirmasi Pesanan', 'Pesanan Anda terkonfirmasi — {{nomor_pesanan}}', {
    heading: 'Pesanan terkonfirmasi',
    paragraphs: [
      SALAM,
      'Terima kasih, pesanan Anda dengan nomor <strong>{{nomor_pesanan}}</strong> sudah kami terima dan terkonfirmasi.',
    ],
    bullets: ['Layanan: {{layanan}}', 'Total: {{total}}', 'Perkiraan selesai: {{tanggal_selesai}}'],
    cta: { label: 'Lihat Detail Pesanan', url: '{{tautan_pesanan}}' },
    closing: 'Kami akan mengabari Anda kembali bila ada perkembangan. Bila ada yang keliru, balas email ini secepatnya.',
  }),
  template('Invoice / Tagihan', 'Invoice {{nomor_invoice}} dari CreatorOS', {
    heading: 'Invoice / tagihan',
    paragraphs: [
      SALAM,
      'Berikut kami sampaikan invoice nomor <strong>{{nomor_invoice}}</strong> untuk layanan {{layanan}} periode {{periode}}.',
    ],
    bullets: ['Total tagihan: {{total_tagihan}}', 'Jatuh tempo: {{jatuh_tempo}}', 'Metode pembayaran: {{metode_pembayaran}}'],
    cta: { label: 'Lihat & Bayar Invoice', url: '{{tautan_invoice}}' },
    closing: 'Setelah pembayaran, mohon kirimkan bukti transfer dengan membalas email ini. Terima kasih.',
  }),
  template('Pengingat Pembayaran', 'Pengingat pembayaran invoice {{nomor_invoice}}', {
    heading: 'Pengingat pembayaran',
    paragraphs: [
      SALAM,
      'Izin mengingatkan, invoice nomor <strong>{{nomor_invoice}}</strong> sebesar {{total_tagihan}} akan jatuh tempo pada <strong>{{jatuh_tempo}}</strong>.',
      'Bila pembayaran sudah dilakukan, abaikan pengingat ini dan terima kasih. Bila belum, Anda dapat membayar melalui tautan di bawah.',
    ],
    cta: { label: 'Bayar Sekarang', url: '{{tautan_invoice}}' },
    closing: 'Butuh perpanjangan waktu atau ada kendala? Balas email ini, kami siap membantu.',
  }),
  template('Pengumuman Fitur Baru', 'Baru di CreatorOS: {{nama_fitur}}', {
    heading: 'Fitur baru: {{nama_fitur}}',
    paragraphs: [
      SALAM,
      'Kabar baik! CreatorOS kini memiliki fitur baru <strong>{{nama_fitur}}</strong> yang membantu Anda {{manfaat_fitur}}.',
      '{{deskripsi_fitur}} Fitur ini sudah tersedia di akun Anda dan bisa langsung dicoba tanpa biaya tambahan.',
    ],
    cta: { label: 'Coba Fitur Baru', url: '{{tautan_fitur}}' },
    closing: 'Kami menantikan masukan Anda agar fitur ini makin baik.',
  }),
  template('Newsletter Bulanan Kreator', 'Newsletter CreatorOS — {{bulan}}', {
    heading: 'Newsletter {{bulan}}',
    paragraphs: [
      SALAM,
      'Berikut rangkuman kabar dan tips kreator bulan ini dari CreatorOS.',
      '<strong>{{judul_artikel_1}}</strong> — {{ringkasan_artikel_1}}<br><strong>{{judul_artikel_2}}</strong> — {{ringkasan_artikel_2}}<br><strong>{{judul_artikel_3}}</strong> — {{ringkasan_artikel_3}}',
    ],
    cta: { label: 'Baca Selengkapnya', url: '{{tautan_newsletter}}' },
    closing: 'Terima kasih sudah membaca. Sampai jumpa bulan depan!',
  }),
  template('Undangan Webinar / Event', 'Undangan: {{nama_event}} — {{tanggal_event}}', {
    heading: 'Undangan {{nama_event}}',
    paragraphs: [
      SALAM,
      'Kami mengundang Anda menghadiri <strong>{{nama_event}}</strong> dengan tema {{tema_event}}.',
    ],
    bullets: ['Tanggal: {{tanggal_event}}', 'Waktu: {{waktu_event}} WIB', 'Tempat/tautan: {{lokasi_event}}', 'Pembicara: {{pembicara}}'],
    cta: { label: 'Daftar Sekarang', url: '{{tautan_pendaftaran}}' },
    closing: 'Tempat terbatas, jadi segera amankan kursi Anda. Sampai jumpa di acara!',
  }),
  template('Konfirmasi Jadwal Meeting', 'Konfirmasi meeting {{tanggal_meeting}} pukul {{waktu_meeting}} WIB', {
    heading: 'Meeting terkonfirmasi',
    paragraphs: [
      SALAM,
      'Meeting kita terkonfirmasi pada <strong>{{tanggal_meeting}} pukul {{waktu_meeting}} WIB</strong> melalui {{media_meeting}}.',
      'Agenda: {{agenda_meeting}}. Tautan bergabung: {{tautan_meeting}}.',
    ],
    cta: { label: 'Tambahkan ke Kalender', url: '{{tautan_kalender}}' },
    closing: 'Bila jadwalnya perlu diubah, kabari kami dengan membalas email ini.',
  }),
  template('Pengingat Meeting', 'Pengingat: meeting hari ini pukul {{waktu_meeting}} WIB', {
    heading: 'Pengingat meeting',
    paragraphs: [
      SALAM,
      'Sekadar mengingatkan, meeting kita dijadwalkan hari ini, <strong>{{tanggal_meeting}} pukul {{waktu_meeting}} WIB</strong>, melalui {{media_meeting}}.',
      'Agenda singkat: {{agenda_meeting}}. Tautan bergabung: {{tautan_meeting}}.',
    ],
    cta: { label: 'Bergabung ke Meeting', url: '{{tautan_meeting}}' },
    closing: 'Sampai jumpa sebentar lagi.',
  }),
  template('Permintaan Testimoni', 'Boleh minta testimoni singkat, {{nama}}?', {
    heading: 'Kami ingin mendengar pengalaman Anda',
    paragraphs: [
      SALAM,
      'Terima kasih sudah menggunakan CreatorOS untuk {{layanan}}. Pengalaman Anda sangat berarti bagi kami dan calon pengguna lain.',
      'Bolehkah kami meminta testimoni singkat tentang hasil yang Anda rasakan? Cukup 2–3 kalimat, dan kami hanya akan menampilkannya setelah persetujuan Anda.',
    ],
    cta: { label: 'Tulis Testimoni', url: '{{tautan_testimoni}}' },
    closing: 'Terima kasih banyak atas dukungan Anda.',
  }),
  template('Survei Kepuasan', 'Survei singkat: bagaimana pengalaman Anda dengan CreatorOS?', {
    heading: 'Survei kepuasan pengguna',
    paragraphs: [
      SALAM,
      'Kami sedang meningkatkan CreatorOS dan masukan Anda sangat kami butuhkan. Survei ini hanya membutuhkan waktu sekitar {{durasi_survei}} menit.',
      'Jawaban Anda bersifat rahasia dan hanya digunakan untuk perbaikan layanan.',
    ],
    cta: { label: 'Isi Survei', url: '{{tautan_survei}}' },
    closing: 'Terima kasih atas waktu dan masukan berharganya.',
  }),
  template('Pemberitahuan Maintenance', 'Pemberitahuan maintenance CreatorOS {{tanggal_maintenance}}', {
    heading: 'Pemberitahuan maintenance',
    paragraphs: [
      SALAM,
      'Untuk meningkatkan keandalan layanan, CreatorOS akan menjalani maintenance terjadwal pada <strong>{{tanggal_maintenance}} pukul {{waktu_mulai}}–{{waktu_selesai}} WIB</strong>.',
      'Selama periode tersebut, {{dampak_maintenance}}. Data Anda tetap aman dan layanan akan kembali normal setelah maintenance selesai.',
    ],
    cta: { label: 'Lihat Status Layanan', url: '{{tautan_status}}' },
    closing: 'Terima kasih atas pengertian Anda.',
  }),
  template('Permintaan Maaf atas Gangguan', 'Permintaan maaf atas gangguan layanan CreatorOS', {
    heading: 'Mohon maaf atas gangguannya',
    paragraphs: [
      SALAM,
      'Kami mohon maaf atas gangguan layanan CreatorOS pada {{waktu_gangguan}} yang mungkin mengganggu pekerjaan Anda.',
      'Penyebabnya {{penyebab_gangguan}}, dan saat ini layanan sudah kembali normal. Kami telah mengambil langkah pencegahan agar kejadian serupa tidak terulang.',
    ],
    cta: { label: 'Lihat Laporan Gangguan', url: '{{tautan_laporan}}' },
    closing: 'Bila Anda masih mengalami kendala, balas email ini dan kami akan membantu secepatnya. Terima kasih atas kesabarannya.',
  }),
  template('Ucapan Hari Raya', 'Selamat {{hari_raya}}, {{nama}}!', {
    heading: 'Selamat {{hari_raya}}',
    paragraphs: [
      SALAM,
      'Segenap tim CreatorOS mengucapkan <strong>Selamat {{hari_raya}}</strong>. Semoga hari yang istimewa ini membawa kesehatan, kebahagiaan, dan semangat baru untuk Anda dan keluarga.',
      'Terima kasih atas kepercayaan dan kebersamaan Anda selama ini. Kami berharap dapat terus menemani perjalanan kreator Anda di tahun yang akan datang.',
    ],
    cta: { label: 'Kunjungi CreatorOS', url: 'https://creatoros.biz.id' },
    closing: 'Selamat merayakan bersama orang-orang tercinta.',
  }),
];
