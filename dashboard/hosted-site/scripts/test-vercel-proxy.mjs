import assert from 'node:assert/strict';
import { randomBytes, scryptSync } from 'node:crypto';
import proxy from '../api/proxy.js';

const originalFetch = globalThis.fetch;
const demoKeys = ['SMARTCANE_DEMO_EMAIL', 'SMARTCANE_DEMO_PASSWORD_VERIFIER', 'SMARTCANE_DEMO_SESSION_SECRET'];
const originalDemoEnv = Object.fromEntries(demoKeys.map((key) => [key, process.env[key]]));
let upstreamRequest;
globalThis.fetch = async (url, options) => {
  upstreamRequest = { url: String(url), options };
  if (String(url).includes('firebasedatabase.app')) return Response.json({ node_id: 1, seq: 528, distance_cm: 36.8, bpm: 97, pulse_ok: true, light_pct: 99, is_dark: false, obstacle: true, fall_alert: false, tilt_deg: 1.9 });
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

  const password = randomBytes(18).toString('base64url');
  const salt = randomBytes(16);
  process.env.SMARTCANE_DEMO_EMAIL = 'demo@smartcane.invalid';
  process.env.SMARTCANE_DEMO_PASSWORD_VERIFIER = `${salt.toString('hex')}:${scryptSync(password, salt, 64).toString('hex')}`;
  process.env.SMARTCANE_DEMO_SESSION_SECRET = randomBytes(32).toString('base64url');
  const login = await proxy.fetch(new Request('https://smart-cane-test.vercel.app/api/proxy?path=auth/login', {
    method: 'POST', headers: { origin: 'https://smart-cane-test.vercel.app', 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ email: process.env.SMARTCANE_DEMO_EMAIL, password }),
  }));
  assert.equal(login.status, 303);
  const sessionCookie = login.headers.getSetCookie().find((value) => value.startsWith('__Host-smartcane_demo='))?.split(';')[0];
  assert.ok(sessionCookie);
  upstreamRequest = null;
  const session = await proxy.fetch(new Request('https://smart-cane-test.vercel.app/api/proxy?path=api/session', { headers: { cookie: sessionCookie } }));
  assert.equal((await session.json()).user.demo, true);
  assert.equal(upstreamRequest, null);
  const people = await proxy.fetch(new Request('https://smart-cane-test.vercel.app/api/proxy?path=api/people', { headers: { cookie: sessionCookie } }));
  assert.equal((await people.json()).people[0].display_name, 'Somchai');
  const node = await proxy.fetch(new Request('https://smart-cane-test.vercel.app/api/proxy?path=api/node/firebase/latest', { headers: { cookie: sessionCookie } }));
  assert.equal((await node.json()).bpm, 97);
  const denied = await proxy.fetch(new Request('https://smart-cane-test.vercel.app/api/proxy?path=api/people', { method: 'POST', headers: { origin: 'https://smart-cane-test.vercel.app', cookie: sessionCookie } }));
  assert.equal(denied.status, 403);
  const logout = await proxy.fetch(new Request('https://smart-cane-test.vercel.app/api/proxy?path=auth/logout', { method: 'POST', headers: { origin: 'https://smart-cane-test.vercel.app', cookie: sessionCookie } }));
  assert.equal(logout.status, 303);
  assert.ok(logout.headers.getSetCookie().some((value) => value.startsWith('__Host-smartcane_demo=;')));
  console.log('Vercel proxy tests passed');
} finally {
  globalThis.fetch = originalFetch;
  for (const key of demoKeys) {
    if (originalDemoEnv[key] === undefined) delete process.env[key];
    else process.env[key] = originalDemoEnv[key];
  }
}
