/** Enable only after the owner has applied and verified the Phase 2 draft. */
export const MULTI_CURRENCY = process.env.NEXT_PUBLIC_FEATURE_MULTI_CURRENCY === '1';

/** MOCK preview only; default off. No production adapter is connected. */
export const AI_IMPORT = process.env.NEXT_PUBLIC_FEATURE_AI_IMPORT === '1';
