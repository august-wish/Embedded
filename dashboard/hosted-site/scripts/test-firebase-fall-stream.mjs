import assert from 'node:assert/strict';
import { acknowledgeFallNotice, advanceFallNotice, applyFirebaseStreamEvent, readFallFlag, readFallSignal } from '../src/firebase-fall-stream.js';

let snapshot = applyFirebaseStreamEvent(null, 'put', JSON.stringify({ path: '/', data: { node_id: 1, seq: 40, fall_alert: false } }));
assert.equal(readFallFlag(snapshot), null);

snapshot = applyFirebaseStreamEvent(snapshot, 'patch', JSON.stringify({ path: '/', data: { seq: 41, fall_alert: true } }));
assert.deepEqual(readFallFlag(snapshot), { nodeId: 1, seq: 41 });

snapshot = applyFirebaseStreamEvent(snapshot, 'put', JSON.stringify({ path: '/fall_alert', data: false }));
assert.equal(readFallFlag(snapshot), null);

assert.equal(applyFirebaseStreamEvent(snapshot, 'put', '{bad json'), snapshot);
assert.equal(readFallFlag({ node_id: 1, seq: 42, fall_alert: 'true' }), null);
assert.deepEqual(readFallSignal({ node_id: 1, seq: 42, fall_alert: false }), { active: false, nodeId: 1, seq: 42 });
assert.equal(readFallSignal({ node_id: 1, seq: 42, fall_alert: 'true' }), null);

let notice = advanceFallNotice(null, { active: true, nodeId: 1, seq: 50 }, 1000);
assert.deepEqual(notice, { active: true, pending: true, nodeId: 1, seq: 50, observedAt: 1000 });
assert.equal(advanceFallNotice(notice, { active: true, nodeId: 1, seq: 51 }, 2000), notice);
notice = advanceFallNotice(notice, { active: false, nodeId: 1, seq: 52 });
assert.equal(notice.pending, true, 'a short-lived flag stays visible until acknowledged');
assert.equal(notice.active, false);
assert.equal(acknowledgeFallNotice(notice), null);

notice = advanceFallNotice(null, { active: true, nodeId: 1, seq: 60 }, 3000);
notice = acknowledgeFallNotice(notice);
assert.equal(notice.pending, false);
assert.equal(advanceFallNotice(notice, { active: true, nodeId: 1, seq: 61 }, 4000), notice, 'the same active signal must not reopen');
notice = advanceFallNotice(notice, { active: false, nodeId: 1, seq: 62 });
assert.equal(notice, null);
notice = advanceFallNotice(notice, { active: true, nodeId: 1, seq: 63 }, 5000);
assert.equal(notice.pending, true, 'a later activation reopens the alert');
console.log('Firebase fall stream event tests passed');
