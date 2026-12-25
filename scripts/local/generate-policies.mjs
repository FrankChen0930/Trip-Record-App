// Offline only: rebuild local B/C policy fingerprints from reviewed layer manifests.
// No credentials, dotenv files, Docker or network are used.
import { readFile, writeFile } from 'node:fs/promises';
import { stagingDatabase } from '../../tests/db/staging-bootstrap.mjs';
import { layerPlan } from './common.mjs';
import { fileSql } from '../staging/common.mjs';
import { fingerprintQuery } from './local-health.mjs';
for (const layer of ['b', 'c']) {
  const db = await stagingDatabase();
  try {
    for (const file of await layerPlan(layer)) await db.exec(await fileSql(file));
    await db.exec(await readFile(new URL('./media.sql', import.meta.url), 'utf8'));
    const fingerprint = (await db.query(fingerprintQuery)).rows[0].coalesce;
    await writeFile(new URL(`./policies-${layer}.json`, import.meta.url), JSON.stringify(fingerprint, null, 2) + '\n');
    console.log(`PASS LOCAL_${layer.toUpperCase()}_POLICIES`);
  } finally { await db.close(); }
}
