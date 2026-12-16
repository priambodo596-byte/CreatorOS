import * as React from 'react';
import NextImage from 'next/image';

/**
 * Gambar remote (thumbnail YouTube, aset Supabase Storage, logo/watermark)
 * yang ukurannya ditentukan className pemanggil (kelas h/w/aspect Tailwind).
 *
 * Kenapa pembungkus, bukan next/image langsung di tiap halaman:
 * - `src` dari database bisa null/kosong; next/image melempar error untuk
 *   src kosong, sedangkan elemen img lama hanya menampilkan gambar rusak.
 *   Di sini src kosong dirender sebagai placeholder seukuran className.
 * - width/height wajib untuk next/image; nilai default hanya petunjuk
 *   aspect-ratio, ukuran tampil tetap dari className pemanggil.
 * Optimasi gambar saat ini nonaktif global (images.unoptimized di
 * next.config.js) karena sumbernya remote dinamis; mengaktifkannya perlu
 * remotePatterns per host dan keputusan biaya/bandwidth tersendiri.
 */
export interface RemoteImageProps
  extends Omit<
    React.ImgHTMLAttributes<HTMLImageElement>,
    'src' | 'width' | 'height' | 'placeholder' | 'srcSet'
  > {
  src?: string | null;
  alt: string;
  width?: number;
  height?: number;
}

export function RemoteImage({
  src,
  alt,
  width = 640,
  height = 360,
  className,
  style,
  loading,
  draggable,
  onError,
  ...rest
}: RemoteImageProps) {
  if (!src) {
    return (
      <span
        aria-hidden="true"
        className={className}
        style={{ display: 'block', ...style }}
      />
    );
  }
  return (
    <NextImage
      src={src}
      alt={alt}
      width={width}
      height={height}
      className={className}
      style={style}
      loading={loading}
      draggable={draggable}
      onError={onError}
      {...rest}
    />
  );
}

export default RemoteImage;
