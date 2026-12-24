import { readFileSync } from 'node:fs';
export const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
export type Row = Record<string, unknown>;
// Only understands the checked-in synthetic seed grammar; unsupported values fail closed.
function split(input: string): string[] {
  let quoted = false, depth = 0, start = 0;
  const parts: string[] = [];
  for (let i = 0; i < input.length; i++) {
    if (input[i] === "'") { if (quoted && input[i + 1] === "'") { i++; continue; } quoted = !quoted; }
    if (!quoted) {
      if ('(['.includes(input[i])) depth++;
      if (')]'.includes(input[i])) depth--;
      if (input[i] === ',' && depth === 0) { parts.push(input.slice(start, i).trim()); start = i + 1; }
    }
  }
  parts.push(input.slice(start).trim());
  return parts;
}
function value(raw: string): unknown {
  if (raw.endsWith('::jsonb')) return JSON.parse(value(raw.slice(0, -7)) as string);
  if (raw.startsWith('array[')) return split(raw.slice(6, raw.indexOf(']::'))).map(value);
  if (raw.startsWith("'") && raw.endsWith("'")) return raw.slice(1, -1).replaceAll("''", "'");
  if (raw === 'null') return null;
  if (raw === 'true' || raw === 'false') return raw === 'true';
  if (/^-?\d+(\.\d+)?$/.test(raw)) return Number(raw);
  throw new Error(`Unsupported synthetic seed token: ${raw}`);
}
export function seed(): Record<string, Row[]> {
  const sql = readFileSync('supabase/seed.sql', 'utf8');
  const tables: Record<string, Row[]> = {};
  for (const match of sql.matchAll(/insert into public\.(\w+) \(([^)]+)\) values\s*([\s\S]*?)\s*on conflict do nothing;/g)) {
    const columns = split(match[2]);
    tables[match[1]] = split(match[3]).map(tuple => Object.fromEntries(split(tuple.slice(1, -1)).map((v, i) => [columns[i], value(v)])));
  }
  return tables;
}
