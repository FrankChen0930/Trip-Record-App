import { OAuthError, oauthConfig } from './oauth.ts';
export function json(value: unknown, status = 200) { return Response.json(value,{status,headers:{'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}}); }
export async function boundedJson(request: Request, max = 16384): Promise<Record<string, unknown>> {
 const text = await boundedText(request,max); const value = JSON.parse(text);
 if (!value || typeof value !== 'object' || Array.isArray(value)) throw new OAuthError('invalid_request');return value;
}
export async function boundedText(request: Request, max = 16384) {
 const reader = request.body?.getReader();if (!reader) throw new OAuthError('invalid_request');
 const chunks: Uint8Array[] = [];let size = 0;
 for (;;) {const {done,value} = await reader.read();if (done) break;size += value.byteLength;if (size > max) {await reader.cancel();throw new OAuthError('invalid_request');} chunks.push(value);}
 return Buffer.concat(chunks).toString('utf8');
}
export function checkRequest(request: Request, config: ReturnType<typeof oauthConfig>, app = false) {
 if (new URL(request.url).origin !== config.issuer || (request.headers.has('host') && request.headers.get('host') !== new URL(config.issuer).host)) throw new OAuthError('invalid_request',403);
 const origin = request.headers.get('origin');
 if ((origin && origin !== config.issuer) || (app && origin !== config.issuer)) throw new OAuthError('invalid_request',403);
}
