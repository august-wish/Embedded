import model from './tilt-model.json' with { type: 'json' };
import { tiltFeatures, WINDOW_SIZE } from './sensor-ai-features.js';

export const SENSOR_AI_MODEL = model.name;
export const SENSOR_AI_WINDOW = WINDOW_SIZE;

function dense(inputs, kernel, bias, activation) {
  const [inputCount, outputCount] = kernel.shape;
  const result = Array.from({ length: outputCount }, (_, output) => {
    let value = bias.values[output];
    for (let input = 0; input < inputCount; input++) value += inputs[input] * kernel.values[input * outputCount + output];
    return activation === 'relu' ? Math.max(0, value) : value;
  });
  return result;
}

export function predictCaneMotion(samples) {
  const features = tiltFeatures(samples);
  if (!features) return null;
  const [firstKernel, firstBias, secondKernel, secondBias] = model.weights;
  const hidden = dense(features, firstKernel, firstBias, 'relu');
  const logits = dense(hidden, secondKernel, secondBias);
  const shifted = logits.map((value) => Math.exp(value - Math.max(...logits)));
  const total = shifted.reduce((sum, value) => sum + value, 0);
  const probabilities = shifted.map((value) => value / total);
  const index = probabilities.indexOf(Math.max(...probabilities));
  return { label: model.labels[index], score: probabilities[index], probabilities };
}

export function emptyCaneWindow() {
  return { nodeId: null, samples: [], lastSeq: null, lastFetchMs: null };
}

// Firebase exposes only "latest"; polling can skip Node seq values between five-second samples.
export function advanceCaneWindow(current, reading) {
  if (!Number.isSafeInteger(reading?.node_id) || !Number.isSafeInteger(reading?.seq) || reading.seq < 0) return current;
  const time = Date.parse(reading.fetched_at_utc);
  if (!Number.isFinite(time)) return current;
  if (current.nodeId === reading.node_id && current.lastSeq === reading.seq) return current;
  if (typeof reading.tilt_deg !== 'number' || !Number.isFinite(reading.tilt_deg) || Math.abs(reading.tilt_deg) > 180) {
    return { nodeId: reading.node_id, samples: [], lastSeq: reading.seq, lastFetchMs: time };
  }
  const newer = current.nodeId === reading.node_id && reading.seq > current.lastSeq;
  // Allow an occasional unchanged Firebase poll without mixing readings from a long outage.
  const cadence = current.lastFetchMs !== null && time - current.lastFetchMs >= 2500 && time - current.lastFetchMs <= 20000;
  const samples = newer && cadence ? current.samples.slice(-(WINDOW_SIZE - 1)) : [];
  samples.push({ seq: reading.seq, tilt_deg: reading.tilt_deg, fetched_at_utc: reading.fetched_at_utc });
  return { nodeId: reading.node_id, samples, lastSeq: reading.seq, lastFetchMs: time };
}
