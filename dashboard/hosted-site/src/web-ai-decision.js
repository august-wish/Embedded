export const CANE_DROP_ALERT_THRESHOLD = 0.9;
export const WEB_AI_ALERT_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export function emptyWebAiDecision() {
  return { nodeId: null, lastSeq: null, armed: true, alert: null };
}

export function isCaneDropAlert(result) {
  return result?.label === 'possible_cane_drop'
    && Number.isFinite(result.score)
    && result.score >= CANE_DROP_ALERT_THRESHOLD;
}

export function advanceWebAiDecision(current, { nodeId, seq, result, observedAt }) {
  if (!Number.isSafeInteger(nodeId) || !Number.isSafeInteger(seq) || seq < 0 || !result) return current;
  if (current.nodeId === nodeId && current.lastSeq === seq) return current;

  const armed = current.nodeId === nodeId ? current.armed : true;
  const next = { ...current, nodeId, lastSeq: seq, armed };
  if (!isCaneDropAlert(result)) return { ...next, armed: true };
  if (!armed) return next;
  return { ...next, armed: false, alert: { nodeId, seq, score: result.score, observedAt } };
}

export function acknowledgeWebAiAlert(current) {
  return current.alert ? { ...current, alert: null } : current;
}

export function restoreWebAiDecision(value, now = Date.now()) {
  const empty = emptyWebAiDecision();
  if (!value || typeof value !== 'object' || typeof value.armed !== 'boolean') return empty;
  if (value.nodeId !== null && !Number.isSafeInteger(value.nodeId)) return empty;
  if (value.lastSeq !== null && (!Number.isSafeInteger(value.lastSeq) || value.lastSeq < 0)) return empty;
  if (value.alert !== null) {
    const alert = value.alert;
    const observedAt = Date.parse(alert?.observedAt);
    if (!Number.isSafeInteger(alert?.nodeId) || !Number.isSafeInteger(alert?.seq)
      || !Number.isFinite(alert?.score) || alert.score < CANE_DROP_ALERT_THRESHOLD || alert.score > 1
      || !Number.isFinite(observedAt) || observedAt > now || now - observedAt > WEB_AI_ALERT_MAX_AGE_MS) return empty;
  }
  return { nodeId: value.nodeId, lastSeq: value.lastSeq, armed: value.armed, alert: value.alert };
}
