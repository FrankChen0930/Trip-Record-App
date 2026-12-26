import { defineConfig } from '@playwright/test';
import home from './playwright.home.config';
const port=new URL(home.use!.baseURL!).port;
// Keep the original import-only flag set, synthetic transport and isolated server.
export default defineConfig<{phase1:boolean;member:number}>({ ...home,
  use:{...home.use,phase1:false,member:22},
  projects:home.projects?.map(project=>({...project,use:{...project.use,viewport:project.name==='desktop-chromium'?{width:1440,height:900}:{width:390,height:844}}})),
  testMatch:/ai-candidates\.spec\.ts|ai-import\.spec\.ts/,
  outputDir:'test-results/phase4a/browser',
  reporter:[['list'],['json',{outputFile:'test-results/phase4a/results.json'}]],
  webServer:{command:`node scripts/dev/start-e2e-server.mjs ${port} e2e-import`,url:`http://127.0.0.1:${port}`,reuseExistingServer:false,timeout:180_000},
});
