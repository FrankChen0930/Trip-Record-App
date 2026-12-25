import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { existsSync } from 'node:fs';
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import { entry, instance, options, request, root, sql, status } from './common.mjs';
import { actors, emailFor, seedSql, writeCredentials, mediaObjects } from './seed-data.mjs';
export async function seed(o) {
  if (!existsSync(join(instance(o.layer).directory, 'ready.json'))) throw new Error('LOCAL_START_REQUIRED');
  const s = status(o.layer);
  // Persist before any Auth mutation. A partial seed must never be replayed by up.
  sql(s.DB_URL, "insert into app_local.installation(key,value) values('seed','started') on conflict(key) do update set value='started';");
  const password = randomBytes(24).toString('base64url');
  const ids = {};
  const usersResponse = await request(s.API_URL, '/auth/v1/admin/users?page=1&per_page=1000', s.SERVICE_ROLE_KEY);
  if (!usersResponse.ok) throw new Error('LOCAL_AUTH_LIST');
  const existing = (await usersResponse.json()).users;
  // Write before changing users, so a partial run still leaves the new synthetic password available.
  writeCredentials(join(root, '.local-supabase'), { layer: o.layer, password, accounts: actors.map(emailFor), generatedAt: new Date().toISOString() });
  for (const actor of actors) {
    const email = emailFor(actor);
    const user = existing.find(u => u.email === email);
    const response = await request(s.API_URL, '/auth/v1/admin/users' + (user ? `/${user.id}` : ''), s.SERVICE_ROLE_KEY, {
      method: user ? 'PUT' : 'POST', body: { email, password, email_confirm: true, user_metadata: { synthetic: true } },
    });
    if (!response.ok) throw new Error('LOCAL_AUTH_CREATE');
    const created = await response.json();
    ids[actor] = created.id;
  }
  sql(s.DB_URL, seedSql(o.layer, ids));
  // SIMULATED GOOGLE IDENTITY: only claim actor; no OAuth request or real Google account.
  sql(s.DB_URL, `insert into auth.identities(id,user_id,provider_id,provider,identity_data,created_at,updated_at)
    values(gen_random_uuid(),'${ids.claim}','local-synthetic-claim','google',jsonb_build_object('sub','local-synthetic-claim','email','${emailFor('claim')}','email_verified',true),now(),now())
    on conflict(provider_id,provider) do update set identity_data=excluded.identity_data;
    notify pgrst, 'reload schema';`);
  console.log('PASS LOCAL_SYNTHETIC_DATA / SIMULATED GOOGLE IDENTITY（僅未綁定認領案例）');
  await seedMedia(s);
  sql(s.DB_URL, "update app_local.installation set value='complete' where key='seed';");
  console.log(`PASS LOCAL_CREDENTIALS_WRITTEN_0600 layer=${o.layer}（請由 owner 在本機開啟 credentials.local.txt）`);
}
export async function seedMedia(s) {
  if (!s.S3_PROTOCOL_ACCESS_KEY_ID || !s.S3_PROTOCOL_ACCESS_KEY_SECRET) {
    console.log('BLOCKED LOCAL_MEDIA_S3_STATUS_KEYS：可用離線 test double；不連線 R2。');
    return;
  }
  const bucket = await request(s.API_URL, '/storage/v1/bucket', s.SERVICE_ROLE_KEY, { method: 'POST', body: { id: 'trip-photos-local', name: 'trip-photos-local', public: false } });
  if (!bucket.ok) {
    const current = await request(s.API_URL, '/storage/v1/bucket/trip-photos-local', s.SERVICE_ROLE_KEY);
    if (!current.ok || (await current.json()).public !== false) throw new Error('LOCAL_MEDIA_BUCKET');
  }
  const client = new S3Client({ endpoint: s.API_URL + '/storage/v1/s3', region: s.S3_PROTOCOL_REGION ?? 'local', forcePathStyle: true,
    credentials: { accessKeyId: s.S3_PROTOCOL_ACCESS_KEY_ID, secretAccessKey: s.S3_PROTOCOL_ACCESS_KEY_SECRET } });
  try {
    for (const item of mediaObjects()) await client.send(new PutObjectCommand({ Bucket: 'trip-photos-local', Key: item.key, Body: item.bytes, ContentType: item.type }));
  } catch { throw new Error('LOCAL_MEDIA_S3_BLOCKED'); }
  finally { client.destroy(); }
  console.log('PASS LOCAL_MEDIA_PNG_WEBP；影片 fixture 未提供，video 驗收仍 BLOCKED。');
}
entry({ url: import.meta.url, run: () => seed(options()) });
