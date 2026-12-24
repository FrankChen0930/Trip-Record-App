import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, chmodSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { assertPrivate, requireTool, BackupError, refuse } from './common.mjs';
import { S3Client } from '@aws-sdk/client-s3';
export const defaultCredentials = join(homedir(), '.config/trip-record-backup/r2-credentials.gpg');
const REQUIRED = ['R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_ENDPOINT', 'R2_BUCKET_NAME'];
// Isolated homes avoid reading user GPG configuration or retaining an agent/cache.
export function spawnGpg(args, options) {
  const home=mkdtempSync(join(tmpdir(),'trip-backup-gpg-'));
  chmodSync(home,0o700);
  const env={PATH:process.env.PATH,HOME:home,LC_ALL:'C'};
  const proc=spawn('gpg',['--homedir',home,...args],{...options,env});
  let cleaned=false;
  const cleanup=()=> {
    if(cleaned) return; cleaned=true;
    spawnSync('gpgconf',['--homedir',home,'--kill','gpg-agent'],{stdio:'ignore',env});
    rmSync(home,{recursive:true,force:true});
  };
  proc.once('close',cleanup);
  proc.once('error',cleanup);
  return proc;
}
// Strict KEY=VALUE parser: no shell semantics, no expansion. Values are never echoed.
export function parseCredentials(text) {
  const values = {};
  for (const raw of text.split('\n')) {
    const line = raw.replace(/\r$/, '').trim();
    if (!line || line.startsWith('#')) continue;
    const m = /^(?:export\s+)?([A-Z][A-Z0-9_]*)=(.*)$/.exec(line);
    if (!m) throw new BackupError('Credentials file has a line that is not KEY=VALUE');
    let value = m[2].trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    if (m[1] in values) throw new BackupError('Duplicate credential key');
    values[m[1]] = value;
  }
  for (const key of REQUIRED) if (!values[key]) refuse('Missing credential configuration');
  const extra = Object.keys(values).filter((k) => !REQUIRED.includes(k));
  if (extra.length) throw new BackupError('Unexpected keys in credentials');
  let url;
  try { url = new URL(values.R2_ENDPOINT); } catch { throw new BackupError('R2_ENDPOINT is not a URL'); }
  if (url.protocol !== 'https:' || !/^[a-z0-9]+\.r2\.cloudflarestorage\.com$/.test(url.hostname) || url.username || url.password || url.port || url.search || url.hash) throw new BackupError('R2_ENDPOINT must be https://<account>.r2.cloudflarestorage.com');
  if (url.pathname !== '/' && url.pathname !== '') throw new BackupError('R2_ENDPOINT must not include a bucket path');
  if (!/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(values.R2_BUCKET_NAME)) throw new BackupError('R2_BUCKET_NAME invalid');
  return values;
}

export function readPassphrase(prompt, input = process.stdin, output = process.stderr) {
  return new Promise((resolvePass, reject) => {
    if (!input.isTTY || !output.isTTY) return reject(new BackupError('Interactive terminal required (no pipes)','TTY_REQUIRED'));
    output.write(prompt);
    const wasRaw=input.isRaw;
    input.setRawMode(true);
    input.resume();
    const secret=Buffer.alloc(8192); let length=0;
    const done=(err)=> {
      input.setRawMode(!!wasRaw); input.pause(); input.removeListener('data',onData); output.write('\n');
      const value=err?undefined:Buffer.from(secret.subarray(0,length)); secret.fill(0);
      if(err) reject(err); else resolvePass(value);
    };
    const onData=(chunk)=> {
      for(const ch of chunk) {
        if(ch===3 || ch===4) { chunk.fill(0); return done(new BackupError('Cancelled')); }
        if(ch===13 || ch===10) { chunk.fill(0); return done(length?undefined:new BackupError('Empty passphrase')); }
        if(ch===127 || ch===8) { if(length) secret[--length]=0; }
        else if(length<secret.length) secret[length++]=ch;
        else { chunk.fill(0); return done(new BackupError('Passphrase too long')); }
      }
      chunk.fill(0);
    };
    input.on('data',onData);
  });
}

// Passphrases never appear in argv or environment; clear the fd payload after write.
export function sendPassphrase(stream,passphrase) {
  const payload=Buffer.concat([passphrase,Buffer.from('\n')]);
  stream.on('error',()=>payload.fill(0));
  stream.end(payload,()=>payload.fill(0));
}

export function gpgDecrypt(file, passphrase) {
  return new Promise((resolveText, reject) => {
    const child = spawnGpg(['--no-options', '--batch', '--no-tty', '--quiet', '--no-symkey-cache',
      '--pinentry-mode', 'loopback', '--passphrase-fd', '3', '--status-fd','4', '--decrypt', file], { stdio: ['ignore', 'pipe', 'ignore', 'pipe','pipe'] });
    let status='';
    child.stdio[4].on('data',c=>{status=(status+c.toString()).slice(-16384);});
    const chunks = [];
    let length = 0;
    child.stdout.on('data', (c) => { length += c.length; if (length > 65536) { c.fill(0); child.kill(); } else chunks.push(c); });
    child.on('error', () => reject(new BackupError('gpg unavailable','CONFIG_INVALID')));
    child.on('close', (code) => {
      const buf = Buffer.concat(chunks);
      const text = buf.toString('utf8');
      buf.fill(0);
      for (const c of chunks) c.fill(0);
      if (code === 0 && length <= 65536) resolveText(text); else reject(new BackupError(/\bBAD_PASSPHRASE\b/.test(status)?'Wrong passphrase':/\bBADMDC\b|\bNODATA\b/.test(status)?'Damaged encrypted file':'Wrong passphrase or damaged file (indistinguishable)','DECRYPTION_FAILED'));
    });
    sendPassphrase(child.stdio[3],passphrase);
  });
}


export function createR2Client(creds) {
  return new S3Client({
    region: 'auto', endpoint: creds.R2_ENDPOINT, forcePathStyle: true, maxAttempts: 1,
    credentials: { accessKeyId: creds.R2_ACCESS_KEY_ID, secretAccessKey: creds.R2_SECRET_ACCESS_KEY },
    requestChecksumCalculation: 'WHEN_REQUIRED', responseChecksumValidation: 'WHEN_REQUIRED',
  });
}
export async function loadR2Credentials(file = defaultCredentials) {
  await assertPrivate(file);
  requireTool('gpg');
  let passphrase;
  try {
    passphrase = await readPassphrase('R2 憑證 GPG 密語（輸入不顯示）：');
    return parseCredentials(await gpgDecrypt(file, passphrase));
  } finally { passphrase?.fill(0); }
}
export async function connectR2(file = defaultCredentials) {
  const creds = await loadR2Credentials(file);
  try { return { client: createR2Client(creds), bucket: creds.R2_BUCKET_NAME }; }
  finally { for (const key of REQUIRED) creds[key] = ''; }
}
