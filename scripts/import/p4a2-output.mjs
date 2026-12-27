import { StringDecoder } from 'node:string_decoder';

const cap = 8192;
function sanitize(text) {
 return text.replace(/\u001b\[[0-9;]*[A-Za-z]/g, '')
  .replace(/eyJ[A-Za-z0-9_.-]*/g, '[JWT]')
  .replace(/[a-z][a-z0-9+.-]*:\/\/[^\s<>"']+/gi, value => {
   try { const url = new URL(value); return url.username || url.password ? '[URL_WITH_CREDENTIALS]' : value; }
   catch { return '[INVALID_URL]'; }
  })
  .replace(/\bBearer\s+[^\s,"']+/gi, 'Bearer [REDACTED]')
  .replace(/(["']?(?:[\w-]*(?:password|passwd|secret|token)|authorization|api[_-]?key|cookie|set-cookie)["']?\s*[:=]\s*)(?:"[^"\n]*"|'[^'\n]*'|[^\s,;]+)/gi, '$1[REDACTED]')
  .replace(/[\x00-\x09\x0b-\x1f\x7f]/g, '');
}

/** Decode split UTF8, redact complete lines, then retain a bounded tail.
 * Drop oversized lines in full so a cut JWT/credential can never escape redaction.
 */
export function outputTail(onLine = () => {}) {
 const decoder = new StringDecoder('utf8');
 let pending = '', dropping = false, truncated = false, tail = Buffer.alloc(0);
 const append = line => {
  const safe = sanitize(line);
  onLine(safe);
  tail = Buffer.concat([tail, Buffer.from(safe)]);
  if (tail.length > cap) {
   truncated = true;
   let start = tail.length - cap;
   while (start < tail.length && (tail[start] & 0xc0) === 0x80) start++;
   tail = tail.subarray(start);
  }
 };
 const consume = text => {
  const parts = text.split('\n');
  for (let i = 0; i < parts.length; i++) {
   if (!dropping) {
    if (Buffer.byteLength(pending) + Buffer.byteLength(parts[i]) > cap * 2) {
     pending = ''; dropping = true; truncated = true;
    } else pending += parts[i];
   }
   if (i < parts.length - 1) {
    append(dropping ? '[OVERSIZED_LINE_OMITTED]\n' : pending + '\n');
    pending = ''; dropping = false;
   }
  }
 };
 return {
  write: data => consume(decoder.write(data)),
  finish: () => {
   consume(decoder.end());
   if (dropping) append('[OVERSIZED_LINE_OMITTED]');
   else if (pending) append(pending);
   return { text: tail.toString('utf8'), bytes: tail.length, truncated };
  },
 };
}
