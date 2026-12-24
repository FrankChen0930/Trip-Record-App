// Build-only source snapshot: never lets Next discover real dotenv files.
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
export function isolatedBuild(root = resolve('.')) {
  // Bounded staging; no backups, credentials, generated caches or dot directories copied.
  const stage = mkdtempSync(join(tmpdir(), 'trip-record-build-'));
  try {
    const allowed = ['app','components','features','lib','stores','public','package.json','tsconfig.json','next.config.ts','postcss.config.mjs'];
    const present = readdirSync(root);
    for (const name of allowed) if (present.includes(name)) cpSync(join(root,name),join(stage,name),{recursive:true, filter: source => !basename(source).startsWith('.env')});
    // Turbopack rejects dependencies linked outside its source root, even when
    // this worktree owns node_modules. Use webpack only in the build snapshot.
    const packagePath = join(stage, 'package.json');
    const pkg = JSON.parse(readFileSync(packagePath, 'utf8'));
    pkg.scripts.build = 'next build --webpack';
    writeFileSync(packagePath, JSON.stringify(pkg, null, 2) + '\n');
    symlinkSync(join(root,'node_modules'),join(stage,'node_modules'),'dir');
    mkdirSync(join(stage,'test-harness'));
    const fonts = join(stage,'test-harness/fonts.cjs');
    const guard = join(stage,'test-harness/network.cjs');
    writeFileSync(fonts, 'module.exports = new Proxy({}, {get:()=>"@font-face {font-family: MockOffline; src: local(Arial); font-weight:100 900;}"});');
    writeFileSync(guard, `const original=globalThis.fetch;globalThis.fetch=(input,init)=>{const u=new URL(typeof input==='string'?input:input.url??input);if(!['localhost','127.0.0.1'].includes(u.hostname))throw new Error('ISOLATED_BUILD_EXTERNAL_FETCH_DENIED');return original(input,{...init,redirect:'error'});};`);
    return { cwd: stage, env: { NEXT_FONT_GOOGLE_MOCKED_RESPONSES: fonts, NODE_OPTIONS: `--require=${guard}` }, cleanup: () => rmSync(stage,{recursive:true,force:true}) };
  } catch(error) { rmSync(stage,{recursive:true,force:true}); throw error; }
}
