const cloudOrigin = 'https://smart-cane-care.stripylapel2.chatgpt.site';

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
      return new Response(upstream.body, { status: upstream.status, headers: responseHeaders });
    } catch {
      return Response.json({ error: 'Caregiver API is unavailable' }, { status: 502 });
    }
  },
};
