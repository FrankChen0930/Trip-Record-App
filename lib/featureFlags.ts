/** Enable only after the owner has applied and verified the Phase 2 draft. */
export const MULTI_CURRENCY = process.env.NEXT_PUBLIC_FEATURE_MULTI_CURRENCY === '1';

/** Default off. Local synthetic adapter requires the local auth guard; otherwise MOCK. */
export const AI_IMPORT = process.env.NEXT_PUBLIC_FEATURE_AI_IMPORT === '1';

/** C08: enable after the additive recycle migration. Default off. */
export const RECYCLE_BIN = process.env.NEXT_PUBLIC_FEATURE_RECYCLE_BIN === '1';

/** B06: ordered trip destinations and shared calendar setting. Default off. */
export const DESTINATIONS = process.env.NEXT_PUBLIC_FEATURE_DESTINATIONS === '1';

/** B07: private personal preferences and explicit trip disclosures. Default off. */
export const PREFERENCES = process.env.NEXT_PUBLIC_FEATURE_PREFERENCES === '1';

/** B12: ordered route detail; default off. */
export const DETAILED_TRANSPORT = process.env.NEXT_PUBLIC_FEATURE_DETAILED_TRANSPORT === '1';

/** B11: lodging calendar reminders and optional allocation; default off. */
export const LODGING_ALLOCATION = process.env.NEXT_PUBLIC_FEATURE_LODGING_ALLOCATION === '1';
