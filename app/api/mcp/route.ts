import { mcpHandler } from '../../../lib/ai-connect/mcp.ts';
import { productionResolver } from '../../../lib/ai-connect/configured.ts';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function POST(request: Request) {return mcpHandler(productionResolver())(request);}
export const GET=POST;
export const DELETE=POST;
