import { configuredResolver } from './runtime.ts';
import type { ConnectionResolver } from './handler.ts';
let resolver: ConnectionResolver|undefined;
export function productionResolver(): ConnectionResolver {
 if(process.env.AI_CONNECT_ENABLED!=='true') return {async resolve(){throw new Error('ENTRY_DISABLED');}};
 try {return resolver??=configuredResolver();} catch {return {async resolve(){throw new Error('CONFIGURATION_REQUIRED');}};}
}

export async function closeProductionResolver() {await resolver?.close?.();resolver=undefined;}
