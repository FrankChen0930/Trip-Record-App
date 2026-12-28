import { operationsHandler } from '../../../../../lib/ai-connect/operations.ts';
import { productionResolver } from '../../../../../lib/ai-connect/configured.ts';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function POST(request: Request) {return operationsHandler(productionResolver())(request);}
