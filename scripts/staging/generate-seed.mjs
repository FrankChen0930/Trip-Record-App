// Generated adapter of the existing synthetic seed; never reads operator inputs.
import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
const source = await readFile(new URL('../../supabase/seed.sql', import.meta.url), 'utf8');
const sha = createHash('sha256').update(source).digest('hex');
let sql = source.replace(/'(0000|1111|2222|3333)'/g, 'null')
  .replace(/, '', ('00000000-0000-4000-8000-00000000001[01]')/g, ', null, $1')
  .replace('begin;', () => "begin;\ndo $$ begin if to_regclass('app_phase1.state') is not null then raise exception 'SEED_BEFORE_PHASE1_REQUIRED'; end if; end $$;");
// Keep schema-compatible legacy text payer/participants, not inferred identity FKs.
sql = sql.replace(/\ncommit;\s*$/, `
update public.trip_members set email='beta@example.test' where id='00000000-0000-4000-8000-000000000022' and user_id is null;
update public.trip_members set email='shared@example.test' where id='00000000-0000-4000-8000-000000000023' and user_id is null;
commit;
`);
await writeFile(new URL('../../supabase/staging/seed.sql', import.meta.url), `-- GENERATED from supabase/seed.sql sha256=${sha}; regenerate with scripts/staging/generate-seed.mjs\n-- STAGING ONLY. Synthetic Auth users do not enable Google OAuth login. Seed BEFORE Phase 1 snapshot.\n${sql}`);
console.log('PASS SEED');
