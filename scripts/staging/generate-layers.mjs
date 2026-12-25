// Local-only generation. Exact snapshots from the reviewed, possibly dirty hotfix tree.
import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
const git = promisify(execFile);
import { pathToFileURL } from 'node:url';
export const root = resolve(new URL('../../', import.meta.url).pathname);
export const sha256 = text => createHash('sha256').update(text).digest('hex');
export async function phaseFiles(base = root) {
  const result = [];
  for (const phase of ['phase1', 'phase2', 'phase3', 'phase4']) {
    const entries = await readdir(join(base, 'supabase', phase)).catch(error => {
      if (phase === 'phase4' && error.code === 'ENOENT') return [];
      throw error;
    });
    const names = entries.filter(name => /^\d+_[a-z0-9_]+\.sql$/.test(name)).sort();
    for (const name of names) result.push(`supabase/${phase}/${name}`);
  }
  return result;
}
export async function generate(sourceTree) {
  if (!sourceTree) throw new Error('SOURCE_TREE');
  const source = resolve(sourceTree);
  const sourceHead = (await git('git', ['-C', source, 'rev-parse', 'HEAD'], { encoding: 'utf8' })).stdout.trim();
  const sourceDirty = Boolean((await git('git', ['-C', source, 'status', '--porcelain', '--untracked-files=no'], { encoding: 'utf8' })).stdout.trim());
  const provenance = [];
  const snapshot = async relative => {
    const bytes = await readFile(join(source, relative));
    const destination = 'supabase/staging/snapshots/' + (relative.includes('/hotfix/') ? 'hotfix/' : '') + relative.split('/').at(-1);
    await mkdir(join(root, destination, '..'), { recursive: true });
    await writeFile(join(root, destination), bytes);
    provenance.push({ source: relative, path: destination, sha256: sha256(bytes) });
    return destination;
  };
  const baseline = await snapshot('supabase/migrations/20261224000000_baseline_inferred.sql');
  const names = ['realtime_drop_trip_itinerary_only', '20261225000100_hotfix_rls', '20261225000500_legacy_anon_policy_cleanup', '20261225000600_ticket_status_unique', '20261225000400_realtime_publication', '20261225000200_storage_media_policies'];
  const hotfix = [];
  for (const name of names) {
    const path = await snapshot(`supabase/hotfix/${name}.sql`);
    if (!name.includes('00400')) hotfix.push(path);
    await snapshot(`supabase/hotfix/${name}.rollback.sql`);
  }
  await snapshot('supabase/hotfix/storage_media_relock.sql');
  // Optional 00300 requires separate live caller fixtures; never silently include it.
  const files = async paths => Promise.all(paths.map(async path => ({ path, sha256: sha256(await readFile(join(root, path))), transaction: path.endsWith('20261225000200_storage_media_policies.sql') })));
  const a = ['supabase/staging/prerequisites.sql', baseline, 'supabase/staging/legacy-acl.sql', 'supabase/migrations/20261225000000_production_storage_state.sql'];
  const b = [...a, ...hotfix];
  // Keep phase dependency order, then timestamp order within each phase. Explicitly
  // exclude maintenance unlock and rollback scripts from the forward chain.
  const drafts = await phaseFiles();
  const c = [...b, ...drafts];
  const rollbackNames = ['storage_media_relock', '20261225000500_legacy_anon_policy_cleanup.rollback', '20261225000600_ticket_status_unique.rollback', '20261225000200_storage_media_policies.rollback', '20261225000100_hotfix_rls.rollback'];
  for (const [layer, paths] of [['legacy_baseline', a], ['hotfix_baseline', b], ['upgrade', c]]) {
    await writeFile(join(root, `supabase/staging/${layer}.json`), JSON.stringify({
      warning: 'STAGING-ONLY, reproduces insecure legacy ACL; apply only to an isolated staging project with synthetic data; never to production',
      layer, sourceHead, sourceDirty, generated: true,
      blocked: [],
      files: await files(paths),
      rollback: layer === 'hotfix_baseline' ? await files(rollbackNames.map(name => `supabase/staging/snapshots/hotfix/${name}.sql`)) : layer === 'upgrade' ? await files(['supabase/phase4/20261226000500_lodging_allocation.rollback.sql', 'supabase/phase4/20261226000400_detailed_transport.rollback.sql', 'supabase/phase4/20261226000300_preferences.rollback.sql', 'supabase/phase4/20261226000200_destinations.rollback.sql', 'supabase/phase4/20261226000100_recycle_bin.rollback.sql', 'supabase/phase4/20261226000010_shared_memos.rollback.sql', 'supabase/phase3/20261226000500_import_adapter.rollback.sql','supabase/phase2/20261226000600_records_archive.rollback.sql','supabase/phase2/20261226000500_travel_money.rollback.sql','supabase/phase2/20261226000400_pretrip.rollback.sql']) : [],
      optional: layer === 'legacy_baseline' ? [] : [{
        description: '00400 optional publication sweep; owner review required, after 00600 and before 00200',
        after: hotfix.find(path => path.includes('00600')),
        before: hotfix.find(path => path.includes('00200')),
        files: await files(['supabase/staging/snapshots/hotfix/20261225000400_realtime_publication.sql']),
        rollback: await files(['supabase/staging/snapshots/hotfix/20261225000400_realtime_publication.rollback.sql']),
      }],
      optionalExcluded: ['00300 Storage cleanup: separate caller validation required', 'maintenance_unlock.sql: explicit owner media gates required'],
    }, null, 2) + '\n');
  }
  await writeFile(join(root, 'supabase/staging/provenance.json'), JSON.stringify({ sourceHead, sourceDirty, files: provenance }, null, 2) + '\n');
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { await generate(process.argv[2]); console.log('PASS LAYERS'); }
  catch { console.error('FAIL LAYERS'); process.exitCode = 1; }
}
