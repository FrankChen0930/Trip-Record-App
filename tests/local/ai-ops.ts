/** Coordinator-only real-p acceptance: nine checks including Day 0, fixed items and recycle.
 * Existing schema:1 seeds need demo seed-extra first. No browser/server registration. */
import { demoArgs } from '../../scripts/ai-ops/args.mjs';
import { verifyScenario } from '../../scripts/ai-ops/verify.mjs';
async function main() {
 const o = demoArgs([...process.argv.slice(2), '--as', 'organizer', 'verify']);
 if (o.layer !== 'p') throw new Error('AI_OPS_P_ONLY');
 process.env.LOCAL_DEBUG = '0';
 const { realRunner } = await import('../../scripts/ai-ops/real.mjs');
 await verifyScenario(await realRunner());
}
main().catch(() => { console.log('FAIL AI_OPS_REAL_P'); process.exitCode = 1; });
