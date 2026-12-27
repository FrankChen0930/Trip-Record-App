/** Coordinator-only p suite. Runs reads before mutations, then supported writes and real concurrency. */
import { writeRealRunner } from '../../scripts/ai-ops/write-real.mjs';
import { verifyScenario } from '../../scripts/ai-ops/verify.mjs';
import { verifyWriteBoundaries } from '../../scripts/ai-ops/write-boundaries.mjs';
import { writeScenario } from '../../scripts/ai-ops/write-scenario.mjs';
async function main() {
 if(process.argv.slice(2).join(' ')!=='--layer p') throw new Error('P4B2_P_ONLY');
 process.env.LOCAL_DEBUG='0';
 const runner=await writeRealRunner();
 await verifyScenario(runner);
 await verifyWriteBoundaries(runner);
 await writeScenario(runner);
 console.log('PASS P4B2_SUPPORTED_REAL_SUITE core_draft=blocked');
}
main().catch(()=>{console.log('FAIL P4B2_REAL_SUITE (no provider/private output)');process.exitCode=1;});
