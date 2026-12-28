import { oauthEndpoint } from '../../../../../lib/ai-connect/http.ts';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export async function GET(request: Request) { return oauthEndpoint(request,'connections'); }
export async function POST(request: Request) { return oauthEndpoint(request,'connections'); }
