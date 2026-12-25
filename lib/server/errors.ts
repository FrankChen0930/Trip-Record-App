/** Stable public errors; never forward database/provider messages. */
export class ServerDataError extends Error {
  readonly code: string;
  readonly status: 400 | 401 | 403 | 404 | 503;
  constructor(code: string, status: 400 | 401 | 403 | 404 | 503) { super(code); this.code = code; this.status = status; }
}
export function dataErrorResponse(error: unknown): Response {
  return Response.json({ error: error instanceof ServerDataError ? error.code : 'REQUEST_FAILED' },
    { status: error instanceof ServerDataError ? error.status : 500 });
}
export function uuid(value: unknown): string {
  if (typeof value !== 'string' || !/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(value)) throw new ServerDataError('INVALID_ID', 400);
  return value;
}
export function reason(value: unknown): string {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > 500) throw new ServerDataError('INVALID_REASON', 400);
  return value.trim();
}

export async function jsonObject(req: Request): Promise<Record<string, unknown>> {
  let value: unknown;
  try { value = await req.json(); } catch { throw new ServerDataError('INVALID_INPUT', 400); }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new ServerDataError('INVALID_INPUT', 400);
  return value as Record<string, unknown>;
}
export function boundedInteger(value: unknown, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max) throw new ServerDataError('INVALID_INPUT', 400);
  return value;
}
