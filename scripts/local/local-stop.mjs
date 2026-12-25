import { rmSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { assertSafeDirectory, cli, entry, instance, options, root, run } from './common.mjs';
export function stop(o) {
  const info = instance(o.layer);
  assertSafeDirectory(join(root, '.local-supabase'));
  assertSafeDirectory(info.directory);
  // Verify identity from the generated config; never accept a project-id argument.
  if (!readFileSync(join(info.directory, 'supabase/config.toml'), 'utf8').startsWith(`# Generated LOCAL ONLY. Never link this project. No automatic repository SQL.\nproject_id = "${info.id}"\n`)) throw new Error('LOCAL_PROJECT_ID');
  run(cli, ['stop', '--workdir', info.directory, ...(o.reset ? ['--no-backup'] : [])], { timeout: 180000 });
  if (o.reset) {
    rmSync(info.directory, { recursive: true });
    const credentials = join(root, '.local-supabase/credentials.local.txt');
    if (existsSync(credentials) && JSON.parse(readFileSync(credentials, 'utf8')).layer === o.layer) rmSync(credentials);
  }
  console.log(o.reset ? 'PASS LOCAL_RESET_OWN_PROJECT' : 'PASS LOCAL_STOPPED_DATA_PERSISTS');
}
entry({ url: import.meta.url, run: () => stop(options(undefined, ['--reset'])) });
