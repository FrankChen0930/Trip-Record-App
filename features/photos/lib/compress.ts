// 瀏覽器端影像壓縮：長邊縮到 2560px、輸出 WebP q0.82。
// createImageBitmap 的 imageOrientation: 'from-image' 會自動套用 EXIF 方向，
// 所以輸出的 WebP 不需要再帶方向資訊。
const MAX_EDGE = 2560;
const QUALITY = 0.82;

export const VIDEO_EXTS = ['mp4', 'mov'];

export function fileExt(name: string): string {
  return name.includes('.') ? name.split('.').pop()!.toLowerCase() : '';
}

export function isVideoFile(file: File): boolean {
  return file.type.startsWith('video/') || VIDEO_EXTS.includes(fileExt(file.name));
}

async function resizeWebp(file: File, maxEdge: number, quality: number): Promise<Blob> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  try {
    const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
    const w = Math.round(bitmap.width * scale);
    const h = Math.round(bitmap.height * scale);

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('無法建立 canvas context');
    ctx.drawImage(bitmap, 0, 0, w, h);

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/webp', quality)
    );
    if (!blob) throw new Error('WebP 轉檔失敗');
    if (blob.type !== 'image/webp') throw new Error('瀏覽器不支援 WebP 編碼');
    return blob;
  } finally {
    bitmap.close();
  }
}

export async function compressToWebp(file: File): Promise<Blob> {
  const blob = await resizeWebp(file, MAX_EDGE, QUALITY);
  // 原圖壓縮後更大時保留原檔；縮圖則一律輸出 WebP。
  return blob.size < file.size ? blob : file;
}

export function makeThumbnail(file: File): Promise<Blob> {
  return resizeWebp(file, 480, 0.75);
}
