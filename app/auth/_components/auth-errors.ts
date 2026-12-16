import { MIN_PASSWORD_LENGTH } from '@/lib/auth-context';

/**
 * Terjemahkan pesan error Supabase Auth (Bahasa Inggris) menjadi pesan
 * Bahasa Indonesia yang jelas dan bisa ditindaklanjuti. Pesan yang tidak
 * dikenal diteruskan apa adanya supaya penyebab aslinya tidak hilang.
 */
export function translateAuthError(message: string): string {
  const lower = message.toLowerCase();

  if (lower.includes('invalid login credentials')) {
    return 'Email atau kata sandi salah. Periksa lagi, atau gunakan "Lupa kata sandi?" bila kamu tidak ingat kata sandimu.';
  }
  if (lower.includes('email not confirmed')) {
    return 'Email belum dikonfirmasi. Buka link konfirmasi yang dikirim ke emailmu, lalu masuk lagi.';
  }
  if (
    lower.includes('user already registered') ||
    lower.includes('already been registered') ||
    lower.includes('already exists')
  ) {
    return 'Email ini sudah terdaftar. Silakan masuk, atau gunakan "Lupa kata sandi?" bila kamu lupa kata sandimu.';
  }
  if (lower.includes('password should be at least') || lower.includes('password must be at least')) {
    return `Kata sandi minimal ${MIN_PASSWORD_LENGTH} karakter.`;
  }
  if (lower.includes('weak password') || lower.includes('password is too weak')) {
    return 'Kata sandi terlalu lemah. Gunakan kata sandi yang lebih panjang dan sulit ditebak.';
  }
  if (lower.includes('invalid email') || lower.includes('unable to validate email')) {
    return 'Format email tidak valid. Periksa alamat email yang kamu ketik.';
  }
  if (
    lower.includes('rate limit') ||
    lower.includes('too many requests') ||
    lower.includes('for security purposes')
  ) {
    return 'Terlalu banyak percobaan. Tunggu beberapa menit, lalu coba lagi.';
  }
  if (
    lower.includes('failed to fetch') ||
    lower.includes('network') ||
    lower.includes('fetch failed')
  ) {
    return 'Tidak bisa terhubung ke server. Periksa koneksi internetmu, lalu coba lagi.';
  }
  if (lower.includes('token has expired') || lower.includes('invalid token') || lower.includes('otp expired')) {
    return 'Link sudah kedaluwarsa atau tidak valid. Minta link baru dari halaman Lupa kata sandi.';
  }
  if (lower.includes('same password') || lower.includes('different from the old password')) {
    return 'Kata sandi baru tidak boleh sama dengan kata sandi lama.';
  }
  if (lower.includes('signup is disabled') || lower.includes('signups not allowed')) {
    return 'Pendaftaran akun baru sedang tidak dibuka. Hubungi pemilik workspace ini.';
  }

  return message;
}
