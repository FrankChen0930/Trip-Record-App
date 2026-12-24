// 不新增資料欄位，縮圖由原始物件 key 推導。
export function thumbKeyFor(storagePath: string): string {
  return storagePath.replace(/\.[^/.]+$/, '') + '_thumb.webp';
}

export function isVideoPath(path: string | null | undefined): boolean {
  return /\.(mp4|mov)$/i.test(path ?? '');
}

export function isPhotoObjectKey(key: unknown): key is string {
  return typeof key === 'string' && key.startsWith('trips/') && !key.includes('..') &&
    /^trips\/[\w-]{1,64}\/day(?:0|[1-9]\d?)\/[A-Za-z0-9_-]+(?:_thumb)?\.(?:webp|jpg|jpeg|png|gif|mp4|mov)$/i.test(key);
}

// Persisted legacy keys share this conservative gate with the hotfix signer and
// offline reconciliation. URL syntax is never part of an object key.
export function isLegacyObjectKey(key: unknown): key is string {
  return typeof key === 'string' && key.length > 0 && key.length <= 512 &&
    !key.startsWith('/') && !/^[A-Za-z]:/.test(key) && !key.includes('\\') && !/[?#]/.test(key) &&
    !key.includes('://') && !key.split('/').some(part => part === '..' || part === '.' || !part) &&
    !/[\p{Cc}]/u.test(key) && !isPhotoObjectKey(key);
}

export function isSafePhotoKey(key: unknown): key is string {
  return isPhotoObjectKey(key) || isLegacyObjectKey(key);
}

// 舊原圖可能是 JPG/PNG；縮圖 key 不保留原副檔名，因此全部檢查。
export function objectReferenceKeys(key: string): string[] {
  if (!/_thumb\.webp$/i.test(key)) return [key];
  const base = key.slice(0, -'_thumb.webp'.length);
  const extensions = ['webp', 'jpg', 'jpeg', 'png', 'gif', 'mp4', 'mov'];
  // 舊物件的副檔名大小寫可能混用，避免引用檢查漏掉原圖。
  const cases = (ext: string): string[] => ext ? cases(ext.slice(1)).flatMap((rest) =>
    [...new Set([ext[0].toLowerCase(), ext[0].toUpperCase()])].map((letter) => letter + rest)) : [''];
  return [key, ...extensions.flatMap((ext) => cases(ext).map((variant) => `${base}.${variant}`))];
}
