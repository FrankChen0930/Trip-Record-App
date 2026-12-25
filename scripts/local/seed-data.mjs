import { readFileSync, mkdirSync, writeFileSync, chmodSync, lstatSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { root, assertSafeDirectory } from './common.mjs';
export const uuid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
export const actors = ['owner', 'alpha', 'beta', 'claim', 'guest', 'outsider'];
export const emailFor = actor => `${actor}.demo@example.test`;
export function seedSql(layer, ids) {
  if (!['b', 'c'].includes(layer) || actors.some(a => !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(ids[a] ?? ''))) throw new Error('LOCAL_SEED_IDS');
  let source = readFileSync(join(root, 'supabase/seed.sql'), 'utf8');
  // Auth users are created through GoTrue, never by copying synthetic password hashes.
  source = source.replace(/insert into auth\.users[\s\S]*?on conflict do nothing;\s*/, '');
  source = source.replace(/, '', ('00000000-0000-4000-8000-00000000001[01]')/g, ', null, $1');
  source = source.replaceAll(uuid(1), ids.owner).replaceAll(uuid(2), ids.alpha)
    .replaceAll('admin@example.test', emailFor('owner')).replaceAll('alpha@example.test', emailFor('alpha'))
    .replace(/'(0000|1111|2222|3333)'/g, 'null')
    .replaceAll('.webp', '.png')
    .replaceAll('Synthetic Korea rail ticket', '合成首爾至釜山車票')
    .replaceAll('Synthetic Korea museum', '合成釜山博物館')
    .replaceAll('37.57, 126.99', '35.18, 129.07');
  const c = layer === 'c' ? `
update public.trip_members set status=case when user_id is null then 'unbound' else 'active' end;
update public.trip_members set platform_role='owner' where id='${uuid(20)}';
update public.group_members set role='admin' where member_id in ('${uuid(20)}','${uuid(22)}');
update public.trips set organizer_member_id=case when group_id='${uuid(10)}' then '${uuid(20)}'::uuid else '${uuid(22)}'::uuid end;
insert into public.trip_members(id,nickname,real_name,user_id,email,status) values('${uuid(24)}','合成單次同行','合成旅人','${ids.guest}','${emailFor('guest')}','active') on conflict do nothing;
insert into public.trip_participants(trip_id,member_id,kind) values
 ('${uuid(40)}','${uuid(21)}','group_member'),('${uuid(41)}','${uuid(24)}','one_off') on conflict do nothing;
` : '';
  return source.replace(/commit;\s*$/, `
update public.trip_members set user_id='${ids.beta}',email='${emailFor('beta')}' where id='${uuid(22)}';
update public.trip_members set email='${emailFor('claim')}' where id='${uuid(23)}' and user_id is null;
insert into public.trip_members(id,nickname,real_name,email) values('${uuid(25)}','合成待邀請','合成未綁定','unbound.demo@example.test') on conflict do nothing;
${c}
commit;
`);
}
export function writeCredentials(directory, payload) {
  assertSafeDirectory(directory);
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const path = join(directory, 'credentials.local.txt');
  if (existsSync(path) && !lstatSync(path).isFile()) throw new Error('LOCAL_CREDENTIAL_FILE');
  // Only locally generated synthetic passwords. Never tokens, service keys or status output.
  writeFileSync(path, JSON.stringify(payload, null, 2) + '\n', { mode: 0o600 });
  chmodSync(path, 0o600);
  return path;
}
export const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jB1sAAAAASUVORK5CYII=', 'base64');
export const webp = Buffer.from('UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA', 'base64');
export function mediaObjects() {
  return [40, 41, 42].flatMap((trip, i) => {
    const base = `trips/${uuid(trip)}/day${i === 2 ? 0 : 1}/${uuid(140 + i)}`;
    return [{ key: base + '.png', bytes: png, type: 'image/png' }, { key: base + '_thumb.webp', bytes: webp, type: 'image/webp' }];
  });
}
