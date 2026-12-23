// Data halaman awal CreatorOS.
//
// CreatorOS adalah workspace pribadi, bukan layanan publik: tidak ada
// statistik pengguna, testimoni, atau paket harga di sini. Semua fitur
// di bawah adalah fitur yang benar-benar ada di dashboard.

export const NAV_LINKS = [
  { label: 'Fitur', href: '#fitur' },
  { label: 'Cara kerja', href: '#cara-kerja' },
  { label: 'Pertanyaan umum', href: '#faq' },
  { label: 'Harga', href: '/beli' },
];

export const FEATURES = [
  {
    icon: 'TrendingUp',
    title: 'Riset tren YouTube',
    description:
      'Lihat topik yang sedang naik, riset kata kunci, dan analisis channel lain, lalu olah hasilnya menjadi ide video dan hook.',
  },
  {
    icon: 'ListChecks',
    title: 'AI Studio',
    description:
      'Kirim pekerjaan seperti script, hook, judul, atau deskripsi ke antrean. Pekerjaan dikerjakan Muse dan hasilnya muncul kembali di halaman fitur tempat kamu memintanya, lengkap dengan statusnya.',
  },
  {
    icon: 'Scissors',
    title: 'Video Editor & AI Clipper',
    description:
      'Susun video di timeline editor, atau potong video milikmu sendiri menjadi klip vertikal pendek dari momen-momen terbaiknya.',
  },
  {
    icon: 'Captions',
    title: 'Transkripsi & subtitle',
    description:
      'Ubah suara di video menjadi teks dan file subtitle SRT/VTT berbahasa Indonesia yang siap dipakai.',
  },
  {
    icon: 'Upload',
    title: 'Upload Center',
    description:
      'Unggah video ke YouTube dari satu tempat: judul, deskripsi, thumbnail, dan subtitle diatur sebelum video diterbitkan.',
  },
  {
    icon: 'BarChart3',
    title: 'Analytics channel',
    description:
      'Pantau performa channel Pridev yang terhubung — subscriber, penayangan, dan video — dari data hasil sinkronisasi YouTube.',
  },
  {
    icon: 'Workflow',
    title: 'Automation',
    description:
      'Rangkai langkah-langkah berulang menjadi workflow, misalnya mengirim pekerjaan ke AI Studio atau memanggil webhook, dan lihat hasil setiap langkahnya.',
  },
];

export const STEPS = [
  {
    number: '1',
    title: 'Riset',
    description:
      'Mulai dari tren dan kata kunci yang sedang dicari penonton, bukan dari tebakan.',
  },
  {
    number: '2',
    title: 'Buat',
    description:
      'Minta script, hook, atau judul lewat antrean AI Studio dan pantau status pekerjaannya.',
  },
  {
    number: '3',
    title: 'Edit',
    description:
      'Potong klip dari videomu sendiri, tambahkan subtitle, dan siapkan thumbnail.',
  },
  {
    number: '4',
    title: 'Unggah & pantau',
    description:
      'Terbitkan lewat Upload Center, lalu lihat hasilnya di Analytics untuk video berikutnya.',
  },
];

export const FAQS = [
  {
    question: 'Apa itu CreatorOS?',
    answer:
      'CreatorOS adalah workspace pribadi untuk mengelola channel YouTube: riset tren, antrean AI Studio, editor video dan clipper, transkripsi subtitle, Upload Center, analytics, dan automation dalam satu dashboard.',
  },
  {
    question: 'Apakah CreatorOS layanan publik atau berbayar?',
    answer:
      'Tidak. CreatorOS dibangun sebagai workspace pribadi, jadi tidak ada paket harga, langganan, atau penawaran untuk umum. Halaman ini hanya pintu masuk ke workspace tersebut.',
  },
  {
    question: 'Siapa yang mengerjakan pekerjaan di AI Studio?',
    answer:
      'Pekerjaan yang kamu kirim masuk antrean dan dikerjakan Muse. Statusnya terlihat di halaman fitur — menunggu antrean, sedang dikerjakan, selesai, atau gagal — dan hasilnya tampil di tempat yang sama.',
  },
  {
    question: 'Video apa saja yang bisa dipotong dengan AI Clipper?',
    answer:
      'Video milikmu sendiri yang kamu unggah ke CreatorOS. Clipper mencari momen terbaik dari video itu dan memotongnya menjadi klip vertikal pendek.',
  },
  {
    question: 'Data di Analytics berasal dari mana?',
    answer:
      'Dari channel YouTube yang terhubung (Pridev), diambil lewat sinkronisasi dengan YouTube. Angka yang tampil adalah angka channel tersebut, bukan contoh atau perkiraan.',
  },
  {
    question: 'Apakah saya perlu akun untuk masuk?',
    answer:
      'Ya. Masuk dengan akun yang sudah terdaftar, atau buat akun baru dari halaman Buat akun. Setelah masuk, kamu langsung diarahkan ke dashboard.',
  },
];
