/** Run explicitly under /tmp/trip-e2e.lock. Synthetic loopback only, ephemeral
 * port; no app, database, credentials or external resources. Not an npm test. */
import { createServer } from 'node:http';
import { createGzip } from 'node:zlib';
import { chromium, request } from 'playwright-core';
import assert from 'node:assert/strict';
import { actionReceipt, historyReceipt, forwardFlight } from './browser-perf-auth.mjs';
import { assertReceiptEqual } from './p4a2-evidence.mjs';
import { receipt, inline, referenced, history } from './p4a2-receipt-fixtures.mjs';

const requestBody = Buffer.from('首爾 서울 🧳');
const fixtures = { inline: inline(receipt), referenced: referenced(receipt), history: history(receipt) };
let posts = 0;
const server = createServer(async (req, res) => {
  if (req.url === '/') { res.setHeader('content-type', 'text/html; charset=utf-8'); res.end('<title>synthetic</title>'); return; }
  posts++;
  const chunks = []; for await (const chunk of req) chunks.push(chunk);
  if (!Buffer.concat(chunks).equals(requestBody)) { res.writeHead(400); res.end(); return; }
  const [shape, charset] = req.url.slice(1).split('/');
  const wire = Buffer.from(fixtures[shape]);
  res.setHeader('content-type', charset === 'utf8' ? 'text/x-component; charset=utf-8' : 'text/x-component');
  const split = wire.indexOf(Buffer.from('首')) + 1; // Split inside one UTF-8 code point.
  assert.ok(split > 0);
  const stream = process.argv.includes('--gzip') ? createGzip() : res;
  if (stream !== res) { res.setHeader('content-encoding', 'gzip'); stream.pipe(res); }
  stream.write(wire.subarray(0, split));
  setImmediate(() => stream.end(wire.subarray(split)));
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
let browser, api;
try {
  browser = await chromium.launch({ headless: true }); api = await request.newContext();
  for (const interception of ['none', 'continue', 'fulfill-buffer', 'fulfill-string']) {
    const context = await browser.newContext({ serviceWorkers: 'block' });
    const captured = new Map();
    if (interception !== 'none') await context.route('**/*', async route => {
      assert.equal(new URL(route.request().url()).origin, origin);
      if (interception === 'continue' || route.request().method() !== 'POST') return route.continue();
      if (interception === 'fulfill-buffer') { captured.set(route.request(), forwardFlight(route)); return void await captured.get(route.request()); }
      const response = await route.fetch({ maxRedirects: 0, maxRetries: 0 });
      try {
        const bytes = await response.body(); captured.set(route.request(), Promise.resolve(bytes));
        await route.fulfill({ response, body: bytes.toString('utf8') });
      } finally { await response.dispose(); }
    });
    const page = await context.newPage(); await page.goto(origin);
    const eventResponses = new Map();
    page.on('response', response => eventResponses.set(response.url(), response));
    const cdp = await context.newCDPSession(page); await cdp.send('Network.enable');
    const ids = new Map();
    cdp.on('Network.responseReceived', event => ids.set(event.response.url, event.requestId));
    for (const shape of Object.keys(fixtures)) for (const charset of ['absent', 'utf8']) {
      const path = `/${shape}/${charset}`, wire = Buffer.from(fixtures[shape]);
      const observed = page.waitForResponse(origin + path);
      const received = await page.evaluate(async path => {
        const r = await fetch(path, { method: 'POST', body: '首爾 서울 🧳' });
        return Array.from(new Uint8Array(await r.arrayBuffer()));
      }, path);
      const response = await observed, bytes = await response.body();
      const rawCDP = await cdp.send('Network.getResponseBody', { requestId: ids.get(origin + path) });
      assert.deepEqual(bytes, Buffer.from(rawCDP.body, rawCDP.base64Encoded ? 'base64' : 'utf8'));
      const original = response.request();
      assert.equal(eventResponses.get(origin + path), response);
      assert.equal(await original.response(), response);
      assert.deepEqual(original.postDataBuffer(), requestBody);
      assert.equal(original.postData(), requestBody.toString('utf8'));
      const replay = await api.post(origin + path, { data: original.postData() });
      try {
        assert.equal(replay.status(), 200);
        assert.deepEqual(Buffer.from(received), wire); // Browser actually consumed correct bytes.
        assert.deepEqual(await replay.body(), wire);
        assert.equal(bytes.equals(wire), charset === 'utf8'); // First difference is CDP body retrieval.
        const capturedBytes = captured.has(original) ? await captured.get(original) : Buffer.from(received);
        assert.deepEqual(capturedBytes, wire);
        const parse = text => shape === 'history' ? historyReceipt(text, receipt.batchId) : actionReceipt(text);
        assert.deepEqual(parse(capturedBytes.toString('utf8')), receipt);
        assert.deepEqual(parse((await replay.body()).toString('utf8')), receipt);
        if (process.argv.includes('--assert-legacy')) assertReceiptEqual(actionReceipt(bytes.toString('utf8')), receipt);
        console.log(JSON.stringify({ interception, shape, charset, compression: process.argv.includes('--gzip') ? 'gzip' : 'none', browser_fetch_equal: true,
          page_body_equal: bytes.equals(wire), cdp_base64: rawCDP.base64Encoded,
          route_bytes_equal: captured.has(original) ? true : null, api_body_equal: true, full_receipt_equal: true }));
      } finally { await replay.dispose(); }
    }
    await context.close();
  }
  assert.equal(posts, 48); // One upstream browser POST plus one explicit replay per case.
} finally { await api?.dispose(); await browser?.close(); await new Promise(resolve => server.close(resolve)); }
