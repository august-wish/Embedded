import assert from 'node:assert/strict';
import proxy from '../api/proxy.js';

const originalFetch = globalThis.fetch;
let upstreamRequest;
globalThis.fetch = async (url, options) => {
  upstreamRequest = { url: String(url), options };
  const headers = new Headers({ 'content-type': 'application/json' });
  headers.append('set-cookie', '__cf_bm=opaque; Domain=chatgpt.site; Secure; HttpOnly');
  headers.append('set-cookie', '__Host-smartcane_session=test; Secure; HttpOnly; SameSite=Strict; Path=/');
  if (String(url).endsWith('/auth/login')) {
    headers.set('location', '/app');
    return new Response(null, { status: 303, headers });
  }
  return new Response(JSON.stringify({ ok: true }), { status: 200, headers });
};

try {
  const read = await proxy.fetch(new Request('https://smart-cane-test.vercel.app/api/proxy?path=api/dashboard&device_id=SC-ESP32-001', { headers: { cookie: '__cf_bm=other; __Host-smartcane_session=test' } }));
  assert.equal(read.status, 200);
  assert.equal(upstreamRequest.url, 'https://smart-cane-care.stripylapel2.chatgpt.site/api/dashboard?device_id=SC-ESP32-001');
  assert.equal(upstreamRequest.options.headers.get('cookie'), '__Host-smartcane_session=test');
  assert.match(read.headers.get('set-cookie'), /HttpOnly/);
  assert.doesNotMatch(read.headers.get('set-cookie'), /__cf_bm/);

  const blocked = await proxy.fetch(new Request('https://smart-cane-test.vercel.app/api/proxy?path=auth/login', { method: 'POST', headers: { origin: 'https://other.example' }, body: 'email=test' }));
  assert.equal(blocked.status, 403);
  const write = await proxy.fetch(new Request('https://smart-cane-test.vercel.app/api/proxy?path=auth/login', { method: 'POST', headers: { origin: 'https://smart-cane-test.vercel.app', 'content-type': 'application/x-www-form-urlencoded' }, body: 'email=test' }));
  assert.equal(write.status, 303);
  assert.equal(write.headers.get('location'), '/app');
  assert.match(write.headers.get('set-cookie'), /^__Host-smartcane_session=/);
  assert.equal(upstreamRequest.options.headers.get('origin'), 'https://smart-cane-care.stripylapel2.chatgpt.site');
  assert.equal(await new Response(upstreamRequest.options.body).text(), 'email=test');

  const noGatewayWrite = await proxy.fetch(new Request('https://smart-cane-test.vercel.app/api/proxy?path=api/telemetry', { method: 'POST', headers: { origin: 'https://smart-cane-test.vercel.app' } }));
  assert.equal(noGatewayWrite.status, 404);
  console.log('Vercel proxy tests passed');
} finally {
  globalThis.fetch = originalFetch;
}
