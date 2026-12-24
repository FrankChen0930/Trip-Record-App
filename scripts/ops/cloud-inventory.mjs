// USER-RUN ONLY. Read-only production inventory: loads .env.local in-process and prints
// aggregate metadata only (PostgREST schema, row counts, member binding counts, R2 list/CORS/lifecycle).
// Never prints secret values or row contents. Output dir must be outside git (default below).
// Usage: node scripts/ops/cloud-inventory.mjs /home/frank/trip-record-backups/inventory-$(date +%Y%m%d)
import { createHash } from 'node:crypto';
import { writeFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';

const APP = new URL('../..', import.meta.url).pathname.replace(/\/$/, '');
const OUT = process.argv[2];
if (!OUT || OUT.startsWith(APP)) { console.error('Output dir required and must be outside the repo'); process.exit(1); }
mkdirSync(OUT, { recursive: true, mode: 0o700 });
process.loadEnvFile(`${APP}/.env.local`);
const req = createRequire(`${APP}/package.json`);

const present = (k) => (process.env[k] ? 'set' : 'missing');
const names = ['NEXT_PUBLIC_SUPABASE_URL','NEXT_PUBLIC_SUPABASE_ANON_KEY','NEXT_PUBLIC_R2_PUBLIC_URL','NEXT_PUBLIC_GOOGLE_MAPS_KEY','NEXT_PUBLIC_GOOGLE_MAP_ID','GOOGLE_PLACES_API_KEY','R2_ACCOUNT_ID','R2_ACCESS_KEY_ID','R2_SECRET_ACCESS_KEY','R2_BUCKET','ALLOWED_ORIGINS','SUPABASE_SERVICE_ROLE_KEY','SUPABASE_DB_URL','DATABASE_URL'];
const report = { env_presence: Object.fromEntries(names.map((n) => [n, present(n)])) };

// ---- Supabase (anon, metadata + counts only) ----
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const projectRefHash = createHash('sha256').update(new URL(url).host).digest('hex').slice(0, 12);
report.supabase = { host_hash: projectRefHash, host_suffix: new URL(url).host.split('.').slice(1).join('.') };
const h = { apikey: key, Authorization: `Bearer ${key}` };
const t0 = Date.now();
const oa = await fetch(`${url}/rest/v1/`, { headers: { ...h, Accept: 'application/openapi+json' } });
report.supabase.rest_status = oa.status;
report.supabase.rest_latency_ms = Date.now() - t0;
if (oa.ok) {
  const spec = await oa.json();
  writeFileSync(`${OUT}/postgrest-openapi-schema.json`, JSON.stringify(spec.definitions ?? {}, null, 2), { mode: 0o600 });
  const defs = spec.definitions ?? {};
  report.supabase.exposed_relations = Object.keys(defs).sort();
  report.supabase.rpc_paths = Object.keys(spec.paths ?? {}).filter((p) => p.startsWith('/rpc/'));
  report.supabase.columns = Object.fromEntries(Object.entries(defs).map(([t, d]) => [t, Object.fromEntries(Object.entries(d.properties ?? {}).map(([c, p]) => [c, `${p.format ?? p.type}${(d.required ?? []).includes(c) ? ' NOT NULL' : ''}${/Primary Key/.test(p.description ?? '') ? ' PK' : ''}${(p.description ?? '').match(/<fk table='([^']+)' column='([^']+)'/) ? ' FK->' + RegExp.$1 + '.' + RegExp.$2 : ''}${p.default !== undefined ? ' default=' + String(p.default).slice(0, 40) : ''}`]))]));
  const counts = {};
  for (const t of report.supabase.exposed_relations) {
    const r = await fetch(`${url}/rest/v1/${t}?select=*&limit=0`, { method: 'HEAD', headers: { ...h, Prefer: 'count=exact' } });
    counts[t] = r.ok ? Number((r.headers.get('content-range') ?? '*/?').split('/')[1]) : `HTTP ${r.status}`;
  }
  report.supabase.row_counts = counts;
  // binding statistics only (no rows)
  const cnt = async (q) => { const r = await fetch(`${url}/rest/v1/trip_members?select=id&${q}&limit=0`, { method: 'HEAD', headers: { ...h, Prefer: 'count=exact' } }); return r.ok ? Number(r.headers.get('content-range').split('/')[1]) : `HTTP ${r.status}`; };
  report.supabase.member_binding = { total: await cnt('id=not.is.null'), user_id_bound: await cnt('user_id=not.is.null'), unbound: await cnt('user_id=is.null'), with_email: await cnt('email=not.is.null'), admins: await cnt('role=eq.admin') };
}
// auth settings (public endpoint: which providers enabled; no secrets)
const as = await fetch(`${url}/auth/v1/settings`, { headers: { apikey: key } });
if (as.ok) { const s = await as.json(); report.supabase.auth_external_enabled = Object.entries(s.external ?? {}).filter(([, v]) => v === true).map(([k]) => k); report.supabase.auth_disable_signup = s.disable_signup; report.supabase.auth_mailer_autoconfirm = s.mailer_autoconfirm; }
// storage buckets visible to anon
const sb = await fetch(`${url}/storage/v1/bucket`, { headers: h });
report.supabase.storage_bucket_list_status = sb.status;
if (sb.ok) report.supabase.storage_buckets = (await sb.json()).map((b) => ({ name: b.name, public: b.public, file_size_limit: b.file_size_limit, allowed_mime_types: b.allowed_mime_types }));

// ---- R2 (S3 API, list metadata only) ----
const { S3Client, ListObjectsV2Command, GetBucketCorsCommand, GetBucketLifecycleConfigurationCommand, ListBucketsCommand } = req('@aws-sdk/client-s3');
const s3 = new S3Client({ region: 'auto', endpoint: `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`, credentials: { accessKeyId: process.env.R2_ACCESS_KEY_ID, secretAccessKey: process.env.R2_SECRET_ACCESS_KEY } });
const bucket = process.env.R2_BUCKET || 'trip-photos';
report.r2 = { bucket_name_is_default: bucket === 'trip-photos' };
try { const lb = await s3.send(new ListBucketsCommand({})); report.r2.buckets_visible = (lb.Buckets ?? []).length; } catch (e) { report.r2.list_buckets = `denied/err: ${e.name}`; }
const objs = []; let token; let pages = 0;
try {
  do { const r = await s3.send(new ListObjectsV2Command({ Bucket: bucket, ContinuationToken: token, MaxKeys: 1000 })); pages++; for (const o of r.Contents ?? []) objs.push({ key: o.Key, size: o.Size, etag: (o.ETag ?? '').replaceAll('"', ''), last_modified: o.LastModified?.toISOString() }); token = r.IsTruncated ? r.NextContinuationToken : undefined; } while (token && pages < 200);
  writeFileSync(`${OUT}/r2-object-manifest.json`, JSON.stringify(objs, null, 0), { mode: 0o600 });
  const kind = (k) => (/_thumb\.webp$/.test(k) ? 'thumb' : /\.(mp4|mov)$/i.test(k) ? 'video' : /\.(webp|jpe?g|png|gif|heic)$/i.test(k) ? 'image' : 'other');
  const agg = {}; for (const o of objs) { const k = kind(o.key); agg[k] ??= { count: 0, bytes: 0 }; agg[k].count++; agg[k].bytes += o.size; }
  report.r2.list_pages = pages; report.r2.object_count = objs.length; report.r2.total_bytes = objs.reduce((a, o) => a + o.size, 0); report.r2.by_kind = agg;
  report.r2.top_prefixes = [...new Set(objs.map((o) => o.key.split('/')[0]))];
  report.r2.trip_prefix_count = new Set(objs.map((o) => o.key.split('/').slice(0, 2).join('/'))).size;
  report.r2.max_object_mb = +(Math.max(0, ...objs.map((o) => o.size)) / 1048576).toFixed(1);
  report.r2.multipart_etags = objs.filter((o) => o.etag.includes('-')).length;
} catch (e) { report.r2.list_objects = `err: ${e.name}`; }
try { const c = await s3.send(new GetBucketCorsCommand({ Bucket: bucket })); report.r2.cors = (c.CORSRules ?? []).map((r) => ({ AllowedMethods: r.AllowedMethods, AllowedOrigins: r.AllowedOrigins, AllowedHeaders: r.AllowedHeaders, MaxAgeSeconds: r.MaxAgeSeconds })); } catch (e) { report.r2.cors = `err: ${e.name}`; }
try { const l = await s3.send(new GetBucketLifecycleConfigurationCommand({ Bucket: bucket })); report.r2.lifecycle_rules = (l.Rules ?? []).map((r) => ({ id: r.ID, status: r.Status })); } catch (e) { report.r2.lifecycle_rules = `none/err: ${e.name}`; }
// public URL reachability (HEAD one object only, no download)
if (objs[0] && process.env.NEXT_PUBLIC_R2_PUBLIC_URL) { const pu = new URL(process.env.NEXT_PUBLIC_R2_PUBLIC_URL); report.r2.public_url_is_r2dev = pu.host.endsWith('.r2.dev'); const r = await fetch(`${pu.origin}/${objs[0].key}`, { method: 'HEAD' }); report.r2.public_head_status = r.status; }

writeFileSync(`${OUT}/cloud-inventory-summary.json`, JSON.stringify(report, null, 2), { mode: 0o600 });
console.log(JSON.stringify(report, (k, v) => (k === 'columns' ? undefined : v), 2));
