import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parseArgs, guard, plan, execute, confirmReset, fileSql, root } from './common.mjs';
export async function main(command, args, env, deps = {}) {
  const report = deps.report ?? (line => console.log(line));
  try {
    const options = parseArgs(args);
    const { ref } = guard(options, env);
    let files;
    if (command === 'init') files = await plan(options);
    else {
      if (options.from || options.layer || options['allow-partial']) throw new Error('CLI_ARGUMENTS');
      files = [{ path: `supabase/staging/${command === 'seed' ? 'seed' : command === 'reset' ? 'reset' : 'health'}.sql` }];
    }
    if (options['dry-run']) {
      for (const file of files) report(`PASS ${file.path}`);
      return 0;
    }
    if (command === 'reset') await (deps.confirm ?? confirmReset)(ref);
    const run = sql => execute(sql, env, deps.spawn);
    if (command === 'init' && !options.from) run(`do $$ begin if exists(select 1 from pg_tables where schemaname='public') then raise exception 'STAGING_PUBLIC_NOT_EMPTY'; end if; end $$;`);
    for (const entry of files) {
      const sql = command === 'init' ? await fileSql(entry) : await readFile(resolve(root, entry.path), 'utf8');
      const output = run(sql);
      if (command === 'health') {
        // Machine output contains fixed check names only; query values never forwarded.
        if (!output.includes('STAGING_HEALTH_PASS')) throw new Error('HEALTH');
      }
      report(`PASS ${entry.path}`);
    }
    return 0;
  } catch (error) {
    const name = /^[A-Z][A-Z0-9_]*$/.test(error.message ?? '') ? error.message : 'STAGING_OPERATION';
    report(`FAIL ${name}`);
    return 1;
  }
}
