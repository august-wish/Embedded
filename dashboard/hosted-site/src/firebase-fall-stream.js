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

export function readFallSignal(snapshot) {
  if (typeof snapshot?.fall_alert !== 'boolean' || !Number.isSafeInteger(snapshot.node_id) || snapshot.node_id < 0
    || !Number.isSafeInteger(snapshot.seq) || snapshot.seq < 0) return null;
  return { active: snapshot.fall_alert, nodeId: snapshot.node_id, seq: snapshot.seq };
}

export function advanceFallNotice(previous, signal, observedAt = Date.now()) {
  if (!signal) return previous;
  if (!signal.active) return previous?.pending ? { ...previous, active: false } : null;
  if (previous?.active && previous.nodeId === signal.nodeId) return previous;
  return { active: true, pending: true, nodeId: signal.nodeId, seq: signal.seq, observedAt };
}

export function acknowledgeFallNotice(previous) {
  if (!previous?.pending) return previous;
  return previous.active ? { ...previous, pending: false } : null;
}
