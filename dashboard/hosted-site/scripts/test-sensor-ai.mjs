import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import * as tf from '@tensorflow/tfjs';
import modelData from '../src/tilt-model.json' with { type: 'json' };
import examples from '../src/tilt-demo-examples.json' with { type: 'json' };
import { tiltFeatures } from '../src/sensor-ai-features.js';
import { advanceCaneWindow, emptyCaneWindow, predictCaneMotion } from '../src/sensor-ai.js';

const data = readFileSync(new URL('../mock-data/sensor_windows.jsonl', import.meta.url), 'utf8');
assert.equal(createHash('sha256').update(data).digest('hex'), modelData.dataset_sha256);

const tfModel = tf.sequential({ layers: [
  tf.layers.dense({ inputShape: [13], units: 24, activation: 'relu' }),
  tf.layers.dense({ units: 4, activation: 'softmax' }),
] });
tfModel.setWeights(modelData.weights.map((weight) => tf.tensor(weight.values, weight.shape)));
for (const [label, example] of Object.entries(examples)) {
  const browserResult = predictCaneMotion(example.tilt_deg);
  assert.equal(browserResult.label, label);
  const input = tf.tensor2d([tiltFeatures(example.tilt_deg)]);
  const output = tfModel.predict(input);
  const tfProbabilities = await output.data();
  browserResult.probabilities.forEach((value, index) => assert.ok(Math.abs(value - tfProbabilities[index]) < 1e-5));
  input.dispose();
  output.dispose();
}

function reading(seq, tiltDeg, second = seq * 5, nodeId = 1) {
  return { node_id: nodeId, seq, tilt_deg: tiltDeg, fetched_at_utc: new Date(Date.UTC(2026, 11, 5, 0, 0, second)).toISOString() };
}
let window = emptyCaneWindow();
for (let seq = 1; seq <= 6; seq++) window = advanceCaneWindow(window, reading(seq, seq));
assert.equal(window.samples.length, 6);
assert.equal(advanceCaneWindow(window, reading(6, 99, 40)).samples.length, 6, 'Repeated seq is ignored');
assert.equal(advanceCaneWindow(window, reading(8, 8, 40)).samples.length, 6, 'Skipped seq is allowed when five-second samples stay ordered');
assert.equal(advanceCaneWindow(window, reading(9, 9, 45)).samples.length, 6, 'An unchanged poll may be followed by a newer seq');
assert.equal(advanceCaneWindow(window, reading(5, 5, 35)).samples.length, 1, 'A restarted or older seq resets the window');
assert.equal(advanceCaneWindow(window, reading(9, 9, 55)).samples.length, 1, 'A fetch gap over 20 seconds resets the window');
assert.equal(advanceCaneWindow(window, reading(7, 7, 45, 2)).samples.length, 1, 'Changing Node resets the window');
assert.equal(advanceCaneWindow(window, reading(7, null, 45)).samples.length, 0, 'Invalid tilt resets the window');
tfModel.dispose();
console.log('Browser sensor AI inference and sampled-sequence tests passed');
