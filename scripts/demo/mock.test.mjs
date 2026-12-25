import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { isolatedEnv } from '../dev/with-isolated-env.mjs';
test('headed demo refuses missing WSLg display before starting any server',()=>{
  const result=spawnSync(process.execPath,['--experimental-strip-types','scripts/demo/mock.mjs'],{encoding:'utf8',env:isolatedEnv(process.env)});
  assert.ifError(result.error);
  assert.equal(result.status,1);
  assert.match(result.stderr,/找不到 DISPLAY／WAYLAND_DISPLAY/);
  assert.doesNotMatch(result.stdout,/Isolated .* workspace/);
});
