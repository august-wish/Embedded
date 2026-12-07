import assert from 'node:assert/strict';
import { acknowledgeWebAiAlert, advanceWebAiDecision, CANE_DROP_ALERT_THRESHOLD, emptyWebAiDecision, restoreWebAiDecision, WEB_AI_ALERT_MAX_AGE_MS } from '../src/web-ai-decision.js';
import { advanceCaneWindow, emptyCaneWindow, predictCaneMotion } from '../src/sensor-ai.js';
import examples from '../src/tilt-demo-examples.json' with { type: 'json' };

const drop = predictCaneMotion(examples.possible_cane_drop.tilt_deg);
const routine = predictCaneMotion(examples.routine_motion.tilt_deg);
assert.equal(drop.label, 'possible_cane_drop');
assert.ok(drop.score >= CANE_DROP_ALERT_THRESHOLD);

let liveWindow = emptyCaneWindow();
for (const [index, tilt_deg] of examples.possible_cane_drop.tilt_deg.entries()) {
  liveWindow = advanceCaneWindow(liveWindow, {
    node_id: 1, seq: 100 + index, tilt_deg,
    fetched_at_utc: new Date(Date.parse('2026-12-07T12:00:00.000Z') + index * 5000).toISOString(),
  });
}
assert.equal(liveWindow.samples.length, 6);
assert.equal(predictCaneMotion(liveWindow.samples).label, 'possible_cane_drop');

const observedAt = '2026-12-07T12:00:00.000Z';
const input = { nodeId: 1, seq: 105, result: drop, observedAt };
let state = advanceWebAiDecision(emptyWebAiDecision(), input);
assert.deepEqual(state.alert, { nodeId: 1, seq: 105, score: drop.score, observedAt });
assert.equal(advanceWebAiDecision(state, input), state, 'repeated seq must not create another alert');

state = acknowledgeWebAiAlert(state);
assert.equal(state.alert, null);
state = advanceWebAiDecision(state, { ...input, seq: 106 });
assert.equal(state.alert, null, 'a continuing drop pattern must not reopen an acknowledged episode');
state = advanceWebAiDecision(state, { ...input, seq: 107, result: routine });
assert.equal(state.armed, true);
state = advanceWebAiDecision(state, { ...input, seq: 108 });
assert.equal(state.alert?.seq, 108, 'a new drop after routine motion creates a new alert');

const belowThreshold = advanceWebAiDecision(emptyWebAiDecision(), {
  ...input, result: { label: 'possible_cane_drop', score: CANE_DROP_ALERT_THRESHOLD - 0.01 },
});
assert.equal(belowThreshold.alert, null);
assert.equal(advanceWebAiDecision(emptyWebAiDecision(), {
  ...input, result: { label: 'possible_cane_drop', score: CANE_DROP_ALERT_THRESHOLD },
}).alert?.seq, 105, 'the threshold is inclusive');
assert.equal(advanceWebAiDecision(emptyWebAiDecision(), { ...input, result: routine }).alert, null);
assert.equal(restoreWebAiDecision(state, Date.parse(observedAt) + 1000).alert?.seq, 108);
assert.equal(restoreWebAiDecision(state, Date.parse(observedAt) + WEB_AI_ALERT_MAX_AGE_MS + 1).alert, null);
console.log('Web AI cane-drop decision tests passed');
