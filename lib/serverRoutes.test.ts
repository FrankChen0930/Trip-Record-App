import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { requireMember, authErrorResponse, AccessError } from './serverAuth.ts';
import { checkOrigin } from './apiGuard.ts';
import { photoUrlsResponse } from './photoUrls.ts';

// Execute the actual route source with real guards and a synthetic Auth/DB client.
// Only module loading is adapted for Next's aliases; upstream services must never run.
for (const path of ['photos/urls', 'photos/presign', 'photos/object', 'places/search', 'places/nearby', 'places/details', 'places/hours', 'places/import-list']) {
  test(`${path}: anonymous 401 and verified Google but unbound 403 before service/body access`, async () => {
    let verified = 0, membership = 0;
    const authorize = (req: Request) => requireMember(req, () => ({
      auth: { getUser: async () => { verified++; return { data: { user: { id: 'synthetic-google-unbound' } }, error: null }; } },
      from: (table: string) => {
        assert.equal(table, 'trip_members');
        const query = { select: () => query, eq: () => query, limit: async () => { membership++; return { data: [], error: null }; } };
        return query;
      },
    }) as never);
    const exports: Record<string, (req: Request) => Promise<Response>> = {};
    const code = ts.transpileModule(readFileSync(`app/api/${path}/route.ts`, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
    runInNewContext(code, { exports, require: (name: string) => {
      if (name === '@/lib/serverAuth') return { requireMember: authorize, authErrorResponse, AccessError };
      if (name === '@/lib/server/mediaWrite') return { authorizeMediaWrite };
      if (name === '@/lib/apiGuard') return { checkOrigin };
      if (name === '@/lib/photoUrls') return { photoUrlsResponse: (req: Request, deps: { sign: (key: string, ttl: number) => Promise<string> }) => photoUrlsResponse(req, { ...deps, authorize }) };
      if (name === 'next/server') return { NextResponse: Response };
      return new Proxy({}, { get: () => () => { throw new Error(`Unexpected service access: ${name}`); } });
    } });
    for (const signedIn of [false, true]) {
      const req = new Request(`https://app.test/api/${path}`, { method: path === 'photos/object' ? 'DELETE' : 'POST', headers: { host: 'app.test', origin: 'https://app.test', ...(signedIn ? { authorization: 'Bearer synthetic-google' } : {}) }, body: 'invalid JSON must not be parsed' });
      const response = await (exports.POST ?? exports.DELETE)(req);
      assert.equal(response.status, signedIn ? 403 : 401);
      assert.deepEqual(await response.json(), { error: signedIn ? 'MEMBER_REQUIRED' : 'AUTH_REQUIRED' });
    }
    assert.equal(verified, 1);
    assert.equal(membership, 1);
  });
}

import { requireTrip } from './serverAuth.ts';
import { thumbKeyFor, isPhotoObjectKey, isVideoPath } from '../features/photos/lib/keys.ts';
import { authorizeMediaWrite } from './server/mediaWrite.ts';
import { deletePhoto } from '../features/photos/lib/deletePhoto.ts';

const tripId = '11111111-1111-4111-8111-111111111111';
const photoId = '22222222-2222-4222-8222-222222222222';
const paths = ['photos/urls', 'photos/presign', 'photos/object', 'places/search', 'places/nearby', 'places/details', 'places/hours', 'places/import-list'];
const callers = ['Anonymous', 'Invalid token', 'Expired token', 'Authenticated-but-unbound', 'Authorized member', 'Cross-group member', 'Administrator'];
const bodies: Record<string, object> = {
  'photos/urls': { tripId, photoIds: [photoId], variant: 'original' },
  'photos/presign': { tripId, day: 1, ext: 'jpg', size: 100, type: 'image/jpeg' },
  'photos/object': { photoId },
  'places/search': { query: '虛構咖啡' }, 'places/nearby': { lat: 25, lng: 121 },
  'places/details': { placeId: 'demo-place' }, 'places/hours': { placeId: 'demo-place' },
  'places/import-list': { url: 'https://www.google.com/maps/placelists/list/demo' },
};
function routeHarness(path: string, caller: string, failService = false, missingPhoto = false, local=false, reservationDenied=false) {
  let serviceCalls = 0, bodyReads = 0;
  const filters: [string, unknown][] = [];
  const photo = { created_by: 'demo-member', id: photoId, trip_id: tripId, is_storage: true, storage_path: `trips/${tripId}/day1/${photoId}.jpg` };
  const client = {
    auth: { getUser: async () => ({ data: { user: { id: 'demo-user' } }, error: caller === 'Invalid token' || caller === 'Expired token' ? { message: 'synthetic auth failure' } : null }) },
    rpc: async (name: string) => { if(name==='app_local_reserve_photo')return {data:null,error:reservationDenied?{message:'LOCAL_FORBIDDEN'}:null};assert.equal(name, 'app_photo_object_shared'); return { data: false, error: null }; },
    from: (table: string) => {
      let deleting = false;
      const result = () => ({ data: table === 'trip_members' ? (caller === 'Authenticated-but-unbound' ? [] : [{ id: 'demo-member', role: caller === 'Administrator' ? 'admin' : 'member' }])
        : table === 'trips' ? { id: tripId, group_id: 'demo-group' }
        : table === 'group_members' ? (caller === 'Cross-group member' ? [] : [{ id: 'demo-link' }])
        : deleting ? [{ id: photoId }] : missingPhoto ? null : photo, error: null });
      const q = {
        select: () => q, eq: (col: string, value: unknown) => { filters.push([col, value]); return q; },
        in: (col: string, ids: string[]) => { filters.push([col, ids]); return Promise.resolve({ data: missingPhoto ? [] : [photo], error: null }); },
        delete: () => { deleting = true; return q; },
        limit: async () => result(), maybeSingle: async () => result(),
        then: (resolve: (value: unknown) => unknown) => Promise.resolve(result()).then(resolve),
      }; return q;
    },
  };
  const authorize = (req: Request) => requireMember(req, () => client as never);
  const service = async () => { serviceCalls++; if (failService) throw new Error('private upstream credentials example.test'); return 'https://media.example.test/signed'; };
  const exports: Record<string, (req: Request) => Promise<Response>> = {};
  const code = ts.transpileModule(readFileSync(`app/api/${path}/route.ts`, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  class Command { input: unknown; constructor(input: unknown) { this.input = input; } }
  runInNewContext(code, { exports, crypto: globalThis.crypto, require: (name: string) => {
    if (name === '@/lib/serverAuth') return { requireMember: authorize, requireTrip, authErrorResponse, AccessError };
    if (name === '@/lib/server/mediaWrite') return { authorizeMediaWrite };
    if (name === '@/lib/apiGuard') return { checkOrigin };
    if (name === '@/lib/photoUrls') return { photoUrlsResponse: (req: Request, deps: { sign: (key: string, ttl: number) => Promise<string> }) => photoUrlsResponse(req, { ...deps, authorize }) };
    if (name === '@/features/photos/lib/keys') return { thumbKeyFor, isPhotoObjectKey, isVideoPath };
    if (name === '@/features/photos/lib/deletePhoto') return { deletePhoto };
    if (name === 'next/server') return { NextResponse: Response };
    if (name === '@/lib/places') return { placesFetch: service, placeBusinessStatus: service, placeOpeningHours: service };
    if (name === '@/lib/googleList') return { fetchGoogleMapsList: service };
    if (name === '@/lib/r2') return { isLocalPhotoStack: () => local, getR2Client: () => ({ send: service }), R2_BUCKET: 'demo-bucket' };
    if (name === '@aws-sdk/client-s3') return { GetObjectCommand: Command, PutObjectCommand: Command, DeleteObjectCommand: Command };
    if (name === '@aws-sdk/s3-request-presigner') return { getSignedUrl: service };
    throw new Error(`Unexpected module: ${name}`);
  } });
  return {
    run: async (body: unknown = bodies[path], origin = 'https://app.example.test') => {
      const req = new Request(`https://app.example.test/api/${path}`, { method: path === 'photos/object' ? 'DELETE' : 'POST', headers: { host: 'app.example.test', origin, ...(caller === 'Anonymous' ? {} : { authorization: 'Bearer demo-token' }) }, body: JSON.stringify(body) });
      const original = req.json.bind(req);
      req.json = () => { bodyReads++; return original(); };
      return (exports.POST ?? exports.DELETE)(req);
    },
    counts: () => ({ serviceCalls, bodyReads }), filters,
  };
}
for (const path of paths) {
  for (const caller of callers) test(`security matrix ${path}: ${caller}`, async () => {
    const h = routeHarness(path, caller);
    const status = caller === 'Anonymous' || caller === 'Invalid token' || caller === 'Expired token' ? 401
      : caller === 'Authenticated-but-unbound' || (caller === 'Cross-group member' && path.startsWith('photos/')) ? 403 : 200;
    const response = await h.run();
    assert.equal(response.status, status);
    if (status !== 200) {
      assert.equal(h.counts().serviceCalls, 0);
      assert.deepEqual(await response.json(), { error: status === 401 ? caller === 'Anonymous' ? 'AUTH_REQUIRED' : 'INVALID_SESSION' : caller === 'Authenticated-but-unbound' ? 'MEMBER_REQUIRED' : 'TRIP_FORBIDDEN' });
      if (caller !== 'Cross-group member') assert.equal(h.counts().bodyReads, 0);
    } else {
      assert.ok(h.counts().serviceCalls > 0);
      if (path === 'photos/urls') {
        assert.equal(response.headers.get('cache-control'), 'no-store');
        assert.ok(h.filters.some(([key, value]) => key === 'trip_id' && value === tripId));
        assert.ok(h.filters.some(([key, value]) => key === 'id' && Array.isArray(value) && value.includes(photoId)));
      }
    }
  });
  test(`security matrix ${path}: origin and input rejected before external service`, async () => {
    const h = routeHarness(path, 'Authorized member');
    assert.equal((await h.run(bodies[path], 'https://hostile.example.test')).status, 403);
    assert.equal(h.counts().bodyReads, 0);
    assert.equal((await h.run({})).status, 400);
    assert.equal(h.counts().serviceCalls, 0);
  });
  test(`security matrix ${path}: upstream errors are redacted`, async () => {
    const h = routeHarness(path, 'Authorized member', true);
    const response = await h.run();
    assert.equal(response.status, 500);
    assert.deepEqual(await response.json(), { error: 'REQUEST_FAILED' });
  });
}
test('security matrix photos/object: missing photo cannot reach R2 even for administrator', async () => {
  const h = routeHarness('photos/object', 'Administrator', false, true);
  assert.equal((await h.run()).status, 403);
  assert.equal(h.counts().serviceCalls, 0);
});
for (const path of ['places/nearby', 'places/search']) test(`security matrix ${path}: invalid coordinates and inherited kind never incur costs`, async () => {
  const h = routeHarness(path, 'Authorized member');
  for (const coordinates of [{ lat: 91, lng: 121 }, { lat: 25, lng: 181 }, { lat: 25 }])
    assert.equal((await h.run({ ...bodies[path], ...coordinates, ...(Object.hasOwn(coordinates, 'lng') ? {} : { lng: undefined }) })).status, 400);
  if (path === 'places/nearby') for (const kind of ['constructor', '__proto__', 'toString'])
    assert.equal((await h.run({ ...bodies[path], kind })).status, 400);
  assert.equal(h.counts().serviceCalls, 0);
});

test('LOCAL ONLY presign reserves uploader path; denied reservation never reaches signer',async()=>{
 const allowed=routeHarness('photos/presign','Authorized member',false,false,true);
 const response=await allowed.run();assert.equal(response.status,200);
 assert.match((await response.json()).key,new RegExp(`^trips/${tripId}/day1/demo-member_`));
 const denied=routeHarness('photos/presign','Authorized member',false,false,true,true);
 assert.equal((await denied.run()).status,403);assert.equal(denied.counts().serviceCalls,0);
});
test('LOCAL ONLY presign reserves video like photos; oversize and denied video never reach the signer',async()=>{
 const video=(size:number)=>({tripId,day:1,ext:'mp4',size,type:'video/mp4'});
 const allowed=routeHarness('photos/presign','Authorized member',false,false,true);
 const response=await allowed.run(video(100));assert.equal(response.status,200);
 assert.match((await response.json()).key,new RegExp(`^trips/${tripId}/day1/demo-member_.*\\.mp4$`));
 const large=routeHarness('photos/presign','Authorized member',false,false,true);
 assert.equal((await large.run(video(50*1024*1024+1))).status,413);assert.equal(large.counts().serviceCalls,0);
 const denied=routeHarness('photos/presign','Authorized member',false,false,true,true);
 assert.equal((await denied.run(video(100))).status,403);assert.equal(denied.counts().serviceCalls,0);
});
