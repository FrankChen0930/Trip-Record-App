import { test as base, expect } from '@playwright/test';
import { installMockBackend } from './mock-backend.ts';
export { id } from './seed.ts';
export { png } from './mock-backend.ts';
export type { Write } from './mock-backend.ts';
export { expect };
export const test = base.extend<{ mock: Awaited<ReturnType<typeof installMockBackend>>; phase1: boolean; member: number | null; rpcAvailable: boolean; clockTime: string | null }>({
  phase1: [false, { option: true }],
  clockTime: [null, { option: true }],
  member: [22, { option: true }],
  rpcAvailable: [true, { option: true }],
  mock: [async ({ page, context, member, rpcAvailable, baseURL, phase1, clockTime }, use, testInfo) => {
    await use(await installMockBackend({page, context, member, rpcAvailable, baseURL: baseURL!, phase1, clockTime, projectName: testInfo.project.name}));
  }, { auto: true }],
});
