/** Enable only after the owner has applied and verified the Phase 2 draft. */
export const MULTI_CURRENCY = process.env.NEXT_PUBLIC_FEATURE_MULTI_CURRENCY === '1';

/** Default off. Local synthetic adapter requires the local auth guard; otherwise MOCK. */
export const AI_IMPORT = process.env.NEXT_PUBLIC_FEATURE_AI_IMPORT === '1';
