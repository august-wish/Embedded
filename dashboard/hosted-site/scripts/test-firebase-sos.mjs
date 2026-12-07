import assert from 'node:assert/strict';
import { acknowledgeFirebaseSosNotice, advanceFirebaseSosNotice, applyFirebaseSosEvent, readFirebaseSos } from '../src/firebase-sos.js';

let snapshot = applyFirebaseSosEvent(null, 'put', JSON.stringify({ path: '/', data: { active: false, simulated: false } }));
assert.deepEqual(readFirebaseSos(snapshot), { active: false, simulated: false, eventKey: null });
snapshot = applyFirebaseSosEvent(snapshot, 'patch', JSON.stringify({ path: '/active', data: true }));
assert.deepEqual(readFirebaseSos(snapshot), { active: true, simulated: false, eventKey: null });
snapshot = applyFirebaseSosEvent(snapshot, 'patch', JSON.stringify({ path: '/', data: { simulated: true } }));
assert.deepEqual(readFirebaseSos(snapshot), { active: true, simulated: true, eventKey: null });
snapshot = applyFirebaseSosEvent(snapshot, 'put', JSON.stringify({ path: '/active', data: false }));
assert.deepEqual(readFirebaseSos(snapshot), { active: false, simulated: true, eventKey: null });
assert.equal(readFirebaseSos({ active: 'true' }), null);
assert.equal(readFirebaseSos({ alert: true }), null);
assert.equal(readFirebaseSos(null), null);
assert.deepEqual(applyFirebaseSosEvent(snapshot, 'put', 'not json'), snapshot);

const active = readFirebaseSos({ active: true, simulated: true, updated_ms: 501 });
const inactive = readFirebaseSos({ active: false, simulated: false, updated_ms: 522 });
let notice = advanceFirebaseSosNotice(null, active, 1000);
assert.deepEqual(notice, { active: true, pending: true, simulated: true, eventKey: '501', observedAt: 1000 });
notice = advanceFirebaseSosNotice(notice, inactive, 2000);
assert.equal(notice.pending, true, 'SOS must remain visible after Firebase clears active');
assert.equal(notice.active, false);
assert.equal(acknowledgeFirebaseSosNotice(notice), null, 'caregiver acknowledgment clears ended SOS');

notice = advanceFirebaseSosNotice(null, active, 1000);
notice = acknowledgeFirebaseSosNotice(notice);
assert.equal(notice.pending, false, 'acknowledgment clears active SOS from the UI');
assert.equal(advanceFirebaseSosNotice(notice, active, 3000), notice, 'polling the same active event must not reopen it');
assert.equal(advanceFirebaseSosNotice(notice, inactive, 4000), null);
notice = advanceFirebaseSosNotice(notice, readFirebaseSos({ active: true, updated_ms: 600 }), 5000);
assert.equal(notice.pending, true, 'a new activation requires another acknowledgment');
console.log('Firebase SOS state tests passed');
