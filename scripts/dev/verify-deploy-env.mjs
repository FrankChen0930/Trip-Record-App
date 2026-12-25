// Explicit process inputs only. No dotenv, Next startup, network or value diagnostics.
import { pathToFileURL } from 'node:url';
import { validateDeployEnv } from '../../lib/env/deploy.mjs';
export function main(input, report = line => console.log(line)) {
  const result = validateDeployEnv(input);
  for (const name of result.ok ? ['DEPLOY_ENV'] : result.invalid) report(`${result.ok ? 'PASS' : 'FAIL'} ${name}`);
  return result.ok ? 0 : 1;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = main(process.env);
