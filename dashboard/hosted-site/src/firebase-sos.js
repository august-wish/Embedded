export function readFirebaseSos(record) {
  if (!record || typeof record !== 'object' || Array.isArray(record) || typeof record.active !== 'boolean') return null;
  return { active: record.active, simulated: record.simulated === true,
    eventKey: Number.isSafeInteger(record.updated_ms) && record.updated_ms >= 0 ? String(record.updated_ms) : null };
}

export function advanceFirebaseSosNotice(previous, signal, observedAt = Date.now()) {
  if (!signal) return previous;
  if (!signal.active) {
    if (!previous) return null;
    return previous.pending ? previous.active ? { ...previous, active: false } : previous : null;
  }
  const sameActivation = previous?.active && (previous.eventKey === signal.eventKey || !signal.eventKey || !previous.eventKey);
  if (sameActivation) return previous.simulated === signal.simulated ? previous : { ...previous, simulated: signal.simulated };
  return { active: true, pending: true, simulated: signal.simulated, eventKey: signal.eventKey, observedAt };
}

export function acknowledgeFirebaseSosNotice(previous) {
  if (!previous?.pending) return previous;
  return previous.active ? { ...previous, pending: false } : null;
}

export function applyFirebaseSosEvent(previous, type, raw) {
  if (type !== 'put' && type !== 'patch') return previous;
  let event;
  try { event = JSON.parse(raw); } catch { return previous; }
  if (!event || typeof event.path !== 'string') return previous;
  if (event.path === '/') {
    if (!event.data || typeof event.data !== 'object' || Array.isArray(event.data)) return null;
    return type === 'patch' ? { ...(previous || {}), ...event.data } : event.data;
  }
  const field = event.path.slice(1);
  if (!['active', 'simulated', 'updated_ms'].includes(field)) return previous;
  return { ...(previous || {}), [field]: event.data };
}
