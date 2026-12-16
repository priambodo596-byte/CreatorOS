# Migrasi CreatorOS — catatan penamaan lama

Beberapa file migrasi lama namanya tidak rapi, misalnya prefix timestamp
ganda (`20260716045646_20260716040000_...`), akhiran ganda
(`..._table.sql.sql`), dan `20260719150915_create_thumbnail_studio_tables.sql`
yang isinya 100% komentar (skema nyatanya ada di
`20260719150942_create_thumbnail_studio_tables.sql`).

**Jangan rename atau hapus file-file itu.** Supabase mencatat versi migrasi
yang sudah diterapkan di database live berdasarkan nama file; mengganti nama
membuat CLI menganggapnya migrasi baru yang belum jalan dan bisa mengacaukan
`supabase migration list` / `db push`. File komentar-saja itu no-op yang
aman saat replay dari kosong (terverifikasi dalam audit P0–P2).

Migrasi baru: satu timestamp `YYYYMMDDHHMMSS_nama_singkat.sql`, idempoten
(`IF NOT EXISTS` / `DROP POLICY IF EXISTS` sebelum `CREATE POLICY`) agar
aman dijalankan ulang dan di database yang sebagian sudah terbentuk manual.
