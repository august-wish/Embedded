import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import * as tf from '@tensorflow/tfjs';
import { tiltFeatures } from '../src/sensor-ai-features.js';

const datasetUrl = new URL('../mock-data/sensor_windows.jsonl', import.meta.url);
const modelUrl = new URL('../src/tilt-model.json', import.meta.url);
const demoExamplesUrl = new URL('../src/tilt-demo-examples.json', import.meta.url);
const source = readFileSync(datasetUrl, 'utf8');
const windows = source.trim().split('\n').map((line) => JSON.parse(line));
const labels = ['routine_motion', 'stationary_cane', 'intentional_lean', 'possible_cane_drop'];
const samples = windows.map((window) => ({
  split: window.split,
  label: labels.indexOf(window.label),
  features: tiltFeatures(window.samples),
}));
if (samples.some((sample) => sample.label < 0 || !sample.features)) throw new Error('Invalid training window');

function tensorsFor(split) {
  const rows = samples.filter((sample) => sample.split === split);
  if (!rows.length) throw new Error(`No ${split} windows`);
  const xs = tf.tensor2d(rows.map((row) => row.features));
  const ys = tf.oneHot(tf.tensor1d(rows.map((row) => row.label), 'int32'), labels.length);
  return { rows, xs, ys };
}

const train = tensorsFor('train');
const validation = tensorsFor('validation');
const test = tensorsFor('test');
const model = tf.sequential({ layers: [
  tf.layers.dense({ inputShape: [train.rows[0].features.length], units: 24, activation: 'relu', kernelInitializer: tf.initializers.glorotUniform({ seed: 2026 }) }),
  tf.layers.dense({ units: labels.length, activation: 'softmax', kernelInitializer: tf.initializers.glorotUniform({ seed: 2027 }) }),
] });
model.compile({ optimizer: tf.train.adam(0.01), loss: 'categoricalCrossentropy', metrics: ['accuracy'] });

await model.fit(train.xs, train.ys, {
  epochs: 140,
  batchSize: 32,
  shuffle: false,
  validationData: [validation.xs, validation.ys],
  verbose: 0,
});

const scores = model.evaluate(test.xs, test.ys);
const syntheticTestAccuracy = Number((await scores[1].data())[0]);
const weights = model.getWeights().map((tensor) => ({ shape: tensor.shape, values: Array.from(tensor.dataSync()) }));
writeFileSync(modelUrl, `${JSON.stringify({
  version: 1,
  name: 'cane-tilt-synthetic-mlp',
  trained_on: 'synthetic_sensor_windows_only',
  dataset_sha256: createHash('sha256').update(source).digest('hex'),
  labels,
  window_size: 6,
  expected_sample_interval_ms: 5000,
  input_features: 'six absolute tilt magnitudes, five absolute step changes, start-to-end change, range; each divided by 90 degrees',
  layers: [{ input: train.rows[0].features.length, output: 24, activation: 'relu' }, { input: 24, output: labels.length, activation: 'softmax' }],
  weights,
}, null, 2)}\n`);
writeFileSync(demoExamplesUrl, `${JSON.stringify(Object.fromEntries(labels.map((label) => {
  const window = windows.find((candidate) => candidate.label === label && candidate.split === 'test');
  return [label, { window_id: window.window_id, tilt_deg: window.samples.map((sample) => sample.tilt_deg) }];
})), null, 2)}\n`);
console.log(`Saved trained model. Synthetic test accuracy: ${(syntheticTestAccuracy * 100).toFixed(1)}% (${test.rows.length} simulated windows; not real-device accuracy).`);

for (const value of [...scores, train.xs, train.ys, validation.xs, validation.ys, test.xs, test.ys]) value.dispose();
model.dispose();
