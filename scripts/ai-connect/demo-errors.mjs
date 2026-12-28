/** Local diagnostics only. Never emit stacks, connection strings or OAuth secrets. */
export function sanitizeDemoError(error,secrets=[]) {
 let message=error instanceof Error?error.message:'Unknown demo failure';
 for(const secret of [...secrets].filter(v=>typeof v==='string' && v.length).sort((a,b)=>b.length-a.length)) message=message.replaceAll(secret,'[REDACTED_SECRET]');
 return message
  .replace(/postgres(?:ql)?:\/\/[^\s'"<>]+/gi,'[REDACTED_DATABASE_URL]')
  .replace(/https?:\/\/[^\s'"<>]+/gi,value=>value.split(/[?#]/)[0]+'[REDACTED_URL_PARAMETERS]')
  .replace(/((?:bearer|(?:access[_-]?|refresh[_-]?)?token|code(?:_verifier)?|password|client_secret)\s*[=:]?\s*)[^\s,;]+/gi,'$1[REDACTED]')
  .replace(/[A-Za-z0-9_.~+/%=-]{24,}/g,'[REDACTED_OPAQUE_VALUE]')
  .replace(/[\r\n\t]+/g,' ').slice(0,800);
}
