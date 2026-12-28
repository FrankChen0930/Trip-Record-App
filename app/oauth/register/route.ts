import { oauthEndpoint } from '../../../lib/ai-connect/http.ts';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export async function POST(request: Request) { return oauthEndpoint(request,'register'); }
