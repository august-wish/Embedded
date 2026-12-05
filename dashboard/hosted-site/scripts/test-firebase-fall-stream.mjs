import assert from 'node:assert/strict';
import { applyFirebaseStreamEvent, readFallFlag } from '../src/firebase-fall-stream.js';

let snapshot = applyFirebaseStreamEvent(null, 'put', JSON.stringify({ path: '/', data: { node_id: 1, seq: 40, fall_alert: false } }));
assert.equal(readFallFlag(snapshot), null);

snapshot = applyFirebaseStreamEvent(snapshot, 'patch', JSON.stringify({ path: '/', data: { seq: 41, fall_alert: true } }));
assert.deepEqual(readFallFlag(snapshot), { nodeId: 1, seq: 41 });

snapshot = applyFirebaseStreamEvent(snapshot, 'put', JSON.stringify({ path: '/fall_alert', data: false }));
assert.equal(readFallFlag(snapshot), null);

assert.equal(applyFirebaseStreamEvent(snapshot, 'put', '{bad json'), snapshot);
assert.equal(readFallFlag({ node_id: 1, seq: 42, fall_alert: 'true' }), null);
console.log('Firebase fall stream event tests passed');
