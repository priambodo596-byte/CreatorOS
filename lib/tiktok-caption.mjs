/**
 * Ambil caption TikTok siap tempel dari hasil Agen Optimasi (tahap 7).
 * Agen diminta menulis bagian persis "## Caption TikTok siap tempel";
 * bagian itu yang dibawa ke draft Pusat Upload supaya panel TikTok
 * tidak mengisi caption dengan seluruh paket optimasi.
 */
export function extractTikTokCaption(text) {
  if (!text) return null;
  const match = String(text).match(
    /(?:^|\n)#{1,4}\s*Caption TikTok siap tempel[^\n]*\n([\s\S]*?)(?=\n#{1,4}\s|\n---\s*\n|$)/i,
  );
  if (!match) return null;
  const caption = match[1]
    .replace(/^```(?:text)?\s*$/gm, '')
    .trim()
    .slice(0, 2200);
  return caption || null;
}
