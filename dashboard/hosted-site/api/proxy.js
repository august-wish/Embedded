import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

const cloudOrigin = 'https://smart-cane-care.stripylapel2.chatgpt.site';
const firebaseUrl = 'https://smart-cane-48bb0-default-rtdb.asia-southeast1.firebasedatabase.app/smart_cane/latest.json';
const demoCookie = '__Host-smartcane_demo';
const demoDurationMs = 24 * 60 * 60 * 1000;

function demoConfig() {
  const email = process.env.SMARTCANE_DEMO_EMAIL?.trim().toLowerCase();
  const verifier = process.env.SMARTCANE_DEMO_PASSWORD_VERIFIER;
  const secret = process.env.SMARTCANE_DEMO_SESSION_SECRET;
  return email && verifier && secret ? { email, verifier, secret } : null;
}

function demoPasswordMatches(password, verifier) {
  const [salt, hash] = verifier.split(':');
  if (!salt || !hash || !/^[a-f0-9]{32}$/.test(salt) || !/^[a-f0-9]{128}$/.test(hash)) return false;
  const actual = scryptSync(password, Buffer.from(salt, 'hex'), 64);
  return timingSafeEqual(actual, Buffer.from(hash, 'hex'));
}

function demoSignature(value, secret) {
  return createHmac('sha256', secret).update(value).digest('base64url');
}

function demoSession(request, config) {
  if (!config) return false;
  const value = request.headers.get('cookie')?.split(';').map((part) => part.trim())
    .find((part) => part.startsWith(`${demoCookie}=`))?.slice(demoCookie.length + 1);
  const match = value?.match(/^(\d+)\.([A-Za-z0-9_-]{22})\.([A-Za-z0-9_-]{43})$/);
  if (!match || Number(match[1]) <= Date.now()) return false;
  const expected = Buffer.from(demoSignature(`${match[1]}.${match[2]}`, config.secret));
  const supplied = Buffer.from(match[3]);
  return expected.length === supplied.length && timingSafeEqual(expected, supplied);
}

function demoSetCookie(config) {
  const token = `${Date.now() + demoDurationMs}.${randomBytes(16).toString('base64url')}`;
  return `${demoCookie}=${token}.${demoSignature(token, config.secret)}; Path=/; Max-Age=86400; Secure; HttpOnly; SameSite=Strict`;
}

function clearCookie(name) {
  return `${name}=; Path=/; Max-Age=0; Secure; HttpOnly; SameSite=Strict`;
}

function demoJson(value, status = 200) {
  return Response.json(value, { status, headers: { 'cache-control': 'no-store' } });
}

function numberInRange(value, min, max) {
  const number = typeof value === 'number' || (typeof value === 'string' && /^\d+(?:\.\d+)?$/.test(value)) ? Number(value) : NaN;
  return Number.isFinite(number) && number >= min && number <= max ? number : null;
}

async function demoFirebase() {
  try {
    const response = await fetch(firebaseUrl, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(4500) });
    if (!response.ok) throw new Error('Firebase unavailable');
    const raw = await response.json();
    if (!Number.isSafeInteger(raw?.node_id) || raw.node_id < 0 || !Number.isSafeInteger(raw?.seq) || raw.seq < 0) throw new Error('Invalid Node record');
    const distance = numberInRange(raw.distance_cm, 0, 1000);
    const pulseOk = typeof raw.pulse_ok === 'boolean' ? raw.pulse_ok : null;
    const measuredBpm = pulseOk ? numberInRange(raw.bpm, 20, 240) : null;
    const bpm = Number.isInteger(measuredBpm) ? measuredBpm : null;
    const light = numberInRange(raw.light_pct, 0, 100);
    return demoJson({
      node_id: raw.node_id, seq: raw.seq, distance_cm: distance, distance_valid: distance !== null,
      distance_state: distance !== null ? 'valid' : raw.distance_cm === 'invalid' ? 'invalid' : 'missing',
      bpm, heart_valid: bpm !== null, pulse_ok: pulseOk, light_pct: light, light_valid: light !== null,
      is_dark: typeof raw.is_dark === 'boolean' ? raw.is_dark : null,
      obstacle: typeof raw.obstacle === 'boolean' ? raw.obstacle : null,
      fall_alert: typeof raw.fall_alert === 'boolean' ? raw.fall_alert : null,
      tilt_deg: numberInRange(raw.tilt_deg, -180, 180), fetched_at_utc: new Date().toISOString(),
      measurement_time_utc: null, freshness: 'unknown_clock', source: 'firebase_rtdb',
    });
  } catch {
    return demoJson({ error: 'Firebase mock feed is unavailable' }, 502);
  }
}

async function demoResponse(path, request, incoming, config) {
  if (path === 'auth/login' && request.method === 'POST' && config) {
    const type = request.headers.get('content-type') || '';
    const body = type.startsWith('application/x-www-form-urlencoded') ? await request.clone().text() : '';
    const form = body.length <= 4096 ? new URLSearchParams(body) : null;
    const email = form?.get('email')?.trim().toLowerCase();
    if (email === config.email) {
      const password = form.get('password') || '';
      if (password.length < 12 || password.length > 128 || !demoPasswordMatches(password, config.verifier)) {
        return new Response(null, { status: 303, headers: { location: '/?error=invalid', 'cache-control': 'no-store' } });
      }
      const headers = new Headers({ location: '/app', 'cache-control': 'no-store' });
      headers.append('set-cookie', demoSetCookie(config));
      headers.append('set-cookie', clearCookie('__Host-smartcane_session'));
      return new Response(null, { status: 303, headers });
    }
  }
  if (!demoSession(request, config)) return null;
  if (path === 'auth/logout' && request.method === 'POST') {
    const headers = new Headers({ location: '/', 'cache-control': 'no-store' });
    headers.append('set-cookie', clearCookie(demoCookie));
    headers.append('set-cookie', clearCookie('__Host-smartcane_session'));
    return new Response(null, { status: 303, headers });
  }
  if (request.method === 'POST') return path === 'auth/login' ? null : demoJson({ error: 'Demo account is read-only' }, 403);
  if (path === 'api/session') return demoJson({ user: { name: 'Demo Caregiver', email: config.email, demo: true } });
  if (path === 'api/people') return demoJson({ people: [{ display_name: 'Somchai', device_id: 'SC-ESP32-001', relationship: 'Demo' }] });
  if (path === 'api/dashboard') {
    if (incoming.searchParams.get('device_id') !== 'SC-ESP32-001') return demoJson({ error: 'Device not linked' }, 403);
    return demoJson({ latest: null, ai_latest: null, active_alerts: [], recent_events: [], contract: { schema_version: '0.2.1' } });
  }
  if (path === 'api/node/firebase/latest') return demoFirebase();
  if (path === 'api/telemetry/latest') return demoJson({ record: null });
  if (path === 'api/telemetry/history') return demoJson({ records: [] });
  if (path === 'api/events') return demoJson({ events: [] });
  return null;
}

function allowed(path, method) {
  if (method === 'GET') return new Set([
    'api/health', 'api/session', 'api/people', 'api/dashboard', 'api/node/firebase/latest',
    'api/telemetry/latest', 'api/telemetry/history', 'api/events',
  ]).has(path);
  if (method === 'POST') return path === 'auth/login' || path === 'auth/logout' || path === 'api/people'
    || /^api\/alerts\/\d+\/acknowledge$/.test(path);
  return false;
}

export default {
  async fetch(request) {
    const incoming = new URL(request.url);
    const path = (incoming.searchParams.get('path') || incoming.pathname.slice(1)).replace(/^\/+/, '');
    if (!allowed(path, request.method)) return new Response('Not found', { status: 404 });
    if (request.method === 'POST' && request.headers.get('origin') !== incoming.origin) {
      return new Response('Forbidden origin', { status: 403 });
    }
    const config = demoConfig();
    const demo = await demoResponse(path, request, incoming, config);
    if (demo) return demo;

    const destination = new URL(`/${path}`, cloudOrigin);
    for (const [key, value] of incoming.searchParams) if (key !== 'path') destination.searchParams.append(key, value);
    const headers = new Headers();
    for (const name of ['accept', 'content-type']) {
      const value = request.headers.get(name);
      if (value) headers.set(name, value);
    }
    const sessionCookie = request.headers.get('cookie')?.split(';').map((part) => part.trim())
      .find((part) => part.startsWith('__Host-smartcane_session='));
    if (sessionCookie) headers.set('cookie', sessionCookie);
    if (request.method === 'POST') headers.set('origin', cloudOrigin);

    try {
      const upstream = await fetch(destination, {
        method: request.method, headers, body: request.method === 'POST' ? request.body : undefined,
        duplex: request.method === 'POST' ? 'half' : undefined, redirect: 'manual', cache: 'no-store',
      });
      const responseHeaders = new Headers({ 'cache-control': 'no-store' });
      for (const name of ['content-type', 'location', 'x-content-type-options']) {
        const value = upstream.headers.get(name);
        if (value) responseHeaders.set(name, value);
      }
      const outgoingSession = upstream.headers.getSetCookie().find((part) => part.startsWith('__Host-smartcane_session='));
      if (outgoingSession) responseHeaders.set('set-cookie', outgoingSession);
      if (path === 'auth/login' && request.headers.get('cookie')?.includes(`${demoCookie}=`)) {
        responseHeaders.append('set-cookie', clearCookie(demoCookie));
      }
      return new Response(upstream.body, { status: upstream.status, headers: responseHeaders });
    } catch {
      return Response.json({ error: 'Caregiver API is unavailable' }, { status: 502 });
    }
  },
};
