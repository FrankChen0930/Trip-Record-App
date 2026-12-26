/** Pure adapter: no I/O, fetching, identity, scheduling or database writes. */
import { validateImport, importLimits, type ImportRequest, type ImportSource, type Payload } from '../domain/import-contract.ts';
import { isLocalDate } from '../domain/time.ts';
import { aiCandidateKeys, aiSourceKeys } from './ai-format.ts';
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
function keys(v: Record<string, unknown>, allowed: readonly string[], path: string) {
  for (const key of Object.keys(v)) if (!allowed.includes(key)) throw new Error(`${path}.${key}：不支援的欄位，請移除；不可指定身分、權限、目標或其他操作`);
}
function string(v: unknown, path: string): string {
  if (typeof v !== 'string' || !v.trim()) throw new Error(`${path}：請提供非空文字`);
  return v;
}
export interface CandidateDraft { requestId: string; pastedOn: string }
export function adaptCandidateReply(text: string, tripId: string, draft: CandidateDraft): ImportRequest {
  if (new TextEncoder().encode(text).length > importLimits.bytes) throw new Error('回覆超過 1 MB，請縮短內容');
  let json = text.trim();
  if (json.startsWith('```')) {
    const fence = /^```json\s*\n([\s\S]*?)\n```$/i.exec(json);
    if (!fence || fence[1].includes('```')) throw new Error('只接受一個完整的 json 程式碼區塊，不可混合說明或多段區塊');
    json = fence[1];
  }
  let input: unknown;
  try { input = JSON.parse(json); } catch { throw new Error('請貼上單一有效 JSON 或完整的 json 程式碼區塊，不可混合說明或多段區塊'); }
  if (!object(input)) throw new Error('回覆需為包含 candidates 的 JSON 物件');
  keys(input, ['candidates'], '$');
  if (!Array.isArray(input.candidates) || !input.candidates.length || input.candidates.length > importLimits.rows) throw new Error('候選需為 1–500 筆');
  if (!tripId || !draft.requestId || !isLocalDate(draft.pastedOn)) throw new Error('草稿已失效，請建立新批次');
  const items = input.candidates.map((row, index) => {
    const path = `candidates[${index}]`;
    if (!object(row)) throw new Error(`${path}：需為物件`);
    keys(row, aiCandidateKeys, path);
    const payload: Payload = { name_zh: string(row.name, `${path}.name`) };
    for (const [from, to] of [['name_local', 'name_local'], ['category', 'category'], ['city', 'city'], ['reason', 'description']]) {
      if (row[from] !== undefined) payload[to] = string(row[from], `${path}.${from}`);
    }
    if (row.cost != null) {
      if (!object(row.cost)) throw new Error(`${path}.cost：需為金額物件或 null`);
      keys(row.cost, ['amount_minor', 'currency', 'unit'], `${path}.cost`);
      payload.estimated_cost = row.cost as Payload;
    }
    if (row.status !== undefined && row.status !== 'unconfirmed') throw new Error(`${path}.status：只接受 unconfirmed（待查），AI 回覆不代表已查證`);
    if (row.sources !== undefined && !Array.isArray(row.sources)) throw new Error(`${path}.sources：需為陣列`);
    const sources: ImportSource[] = (row.sources as unknown[] | undefined ?? []).map((source, s) => {
      const at = `${path}.sources[${s}]`;
      if (!object(source)) throw new Error(`${at}：需為物件`);
      keys(source, aiSourceKeys, at);
      const title = string(source.title, `${at}.title`);
      if (source.date !== undefined && (typeof source.date !== 'string' || !isLocalDate(source.date))) throw new Error(`${at}.date：需為有效來源日期`);
      return { platform: 'ai', title, ...(source.url !== undefined ? { url: string(source.url, `${at}.url`) } : {}), obtained_on: draft.pastedOn, visibility: 'trip', field: 'description', status: 'unconfirmed', description: [source.date ? `來源日期：${source.date}` : '來源日期：未知', source.claim !== undefined ? string(source.claim, `${at}.claim`) : ''].filter(Boolean).join('；') };
    });
    // Always retain provenance even when the conversation gives no external sources.
    if (!sources.length) sources.push({ platform: 'ai', title: 'AI 對話回覆', obtained_on: draft.pastedOn, visibility: 'trip', field: 'name_zh', status: 'unconfirmed' });
    return { client_ref: `candidate-${index + 1}`, kind: 'candidate' as const, payload, sources, depends_on: [] };
  });
  const request: ImportRequest = { schema_version: '1.0', request_id: draft.requestId, mode: 'preview', target: { type: 'trip', id: tripId }, items };
  const result = validateImport(request);
  if (!result.ok) throw new Error(`候選格式不符，請修正：\n${result.issues.map(i => `${i.path}：${i.reason}`).join('\n')}`);
  return result.request;
}
