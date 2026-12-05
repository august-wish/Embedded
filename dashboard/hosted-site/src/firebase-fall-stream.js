export function applyFirebaseStreamEvent(previous, type, raw) {
  if (type !== 'put' && type !== 'patch') return previous;
  let event;
  try { event = JSON.parse(raw); } catch { return previous; }
  if (!event || typeof event.path !== 'string') return previous;
  if (event.path === '/') {
    if (!event.data || typeof event.data !== 'object' || Array.isArray(event.data)) return previous;
    return type === 'patch' ? { ...(previous || {}), ...event.data } : event.data;
  }
  const field = event.path.slice(1);
  if (!['node_id', 'seq', 'fall_alert'].includes(field)) return previous;
  return { ...(previous || {}), [field]: event.data };
}

export function readFallFlag(snapshot) {
  if (snapshot?.fall_alert !== true || !Number.isSafeInteger(snapshot.node_id) || !Number.isSafeInteger(snapshot.seq)) return null;
  return { nodeId: snapshot.node_id, seq: snapshot.seq };
}
