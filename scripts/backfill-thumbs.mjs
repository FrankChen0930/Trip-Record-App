// 使用者手動執行：預設只檢查，傳入 --apply 才會下載原圖並上傳缺少的縮圖。
import { loadEnvFile } from 'node:process';
import { fileURLToPath } from 'node:url';
import { S3Client, HeadObjectCommand, GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { createClient } from '@supabase/supabase-js';
import { thumbKeyFor, isVideoPath, isPhotoObjectKey } from '../features/photos/lib/keys.ts';

async function main() {
  const args = process.argv.slice(2);
  if (args.some((arg) => arg !== '--apply')) throw new Error('只支援 --apply 參數');
  const apply = args.includes('--apply');
  try {
    loadEnvFile(fileURLToPath(new URL('../.env.local', import.meta.url)));
  } catch (error) {
    if (error.code !== 'ENOENT') throw new Error('.env.local 讀取失敗');
  }
  const required = ['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_BUCKET',
    'NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_ANON_KEY'];
  const missing = required.filter((name) => !process.env[name]);
  if (missing.length) throw new Error(`缺少環境變數：${missing.join(', ')}`);
  const env = process.env;
  const bucket = env.R2_BUCKET;
  const r2 = new S3Client({
    region: 'auto', endpoint: `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
    credentials: { accessKeyId: env.R2_ACCESS_KEY_ID, secretAccessKey: env.R2_SECRET_ACCESS_KEY },
  });
  const db = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  // sharp 僅供離線腳本使用，dry-run 不載入也不下載原圖。
  const sharp = apply ? (await import('sharp')).default : null;
  console.log(`模式：${apply ? 'APPLY（補上缺少縮圖）' : 'DRY RUN（不寫入）'}；並行上限 4`);
  const paths = new Set();
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await db.from('trip_photos').select('id,storage_path')
      .eq('is_storage', true).order('id').range(offset, offset + 999);
    if (error) throw new Error('讀取照片清單失敗');
    for (const row of data ?? []) {
      if (row.storage_path && !isVideoPath(row.storage_path)) paths.add(row.storage_path);
    }
    if (!data || data.length < 1000) break;
  }
  const keys = [...paths];
  let next = 0;
  let done = 0;
  let existing = 0;
  let absent = 0;
  let written = 0;
  let failed = 0;
  async function worker() {
    while (next < keys.length) {
      const key = keys[next++];
      try {
        if (!isPhotoObjectKey(key) || key.endsWith('_thumb.webp')) throw new Error('無效的原圖 key');
        const thumbKey = thumbKeyFor(key);
        let exists = true;
        try {
          await r2.send(new HeadObjectCommand({ Bucket: bucket, Key: thumbKey }));
        } catch (error) {
          if (error.$metadata?.httpStatusCode !== 404) throw error;
          exists = false;
        }
        if (exists) {
          existing++;
          console.log(`已存在：${thumbKey}`);
        } else {
          absent++;
          if (apply) {
            const original = await r2.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
            if (!original.Body) throw new Error('原圖沒有內容');
            const input = await original.Body.transformToByteArray();
            const thumb = await sharp(input).rotate()
              .resize({ width: 480, height: 480, fit: 'inside', withoutEnlargement: true })
              .webp({ quality: 75 }).toBuffer();
            await r2.send(new PutObjectCommand({ Bucket: bucket, Key: thumbKey, Body: thumb, ContentType: 'image/webp' }));
            written++;
          }
          console.log(`${apply ? '已補上' : '待補上'}：${thumbKey}`);
        }
      } catch {
        // 不輸出 SDK 錯誤物件，避免把網址或憑證帶進紀錄。
        failed++;
        console.error(`處理失敗：${key}`);
      } finally {
        console.log(`進度 ${++done}/${keys.length}`);
      }
    }
  }
  try {
    await Promise.all(Array.from({ length: 4 }, () => worker()));
    console.log(`完成：已存在 ${existing}，缺少 ${absent}，新增 ${written}，失敗 ${failed}`);
    if (failed) process.exitCode = 1;
  } finally {
    r2.destroy();
  }
}

main().catch((error) => {
  // 頂層僅列出本腳本產生的設定錯誤，其他錯誤不展開細節。
  const message = error instanceof Error && /^(只支援|缺少環境變數|讀取照片清單失敗|\.env\.local)/.test(error.message)
    ? error.message : '回填未完成，請檢查環境設定與連線';
  console.error(message);
  process.exitCode = 1;
});
