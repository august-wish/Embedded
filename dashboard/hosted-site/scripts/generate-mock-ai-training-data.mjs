import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Synthetic cane-motion windows for developing a classifier, never hardware evidence.
const outputDirectory = fileURLToPath(new URL('../mock-data/', import.meta.url));
const labels = ['routine_motion', 'stationary_cane', 'intentional_lean', 'possible_cane_drop'];
const samplesPerWindow = 6;
const windowsPerLabel = 100;
const sampleIntervalMs = 5000;
let seed = 0x5c2026;

function random() {
  seed ^= seed << 13;
  seed ^= seed >>> 17;
  seed ^= seed << 5;
  return (seed >>> 0) / 0x100000000;
}
function between(min, max) { return min + random() * (max - min); }
function round(value, digits = 1) { return Number(value.toFixed(digits)); }
function bounded(value, min, max) { return Math.max(min, Math.min(max, value)); }

function tiltSeries(label) {
  const sign = random() < 0.5 ? -1 : 1;
  const baseline = between(-7, 7);
  if (label === 'routine_motion') {
    const phase = between(0, Math.PI * 2);
    const amplitude = between(4, 14);
    return Array.from({ length: samplesPerWindow }, (_, index) => round(baseline + Math.sin(index * 1.35 + phase) * amplitude + between(-3, 3)));
  }
  if (label === 'stationary_cane') {
    return Array.from({ length: samplesPerWindow }, () => round(baseline + between(-2.5, 2.5)));
  }
  const peak = sign * between(35, 80);
  if (label === 'intentional_lean') {
    const profile = [0, 0.35, 0.8, 1, 0.55, 0.1];
    return profile.map((fraction) => round(baseline + peak * fraction + between(-3, 3)));
  }
  const onset = random() < 0.5 ? 2 : 3;
  return Array.from({ length: samplesPerWindow }, (_, index) => round(index < onset ? baseline + between(-4, 4) : baseline + peak + between(-5, 5)));
}

function makeWindow(label, index, windowNumber) {
  const seqStart = 100000 + (windowNumber - 1) * samplesPerWindow;
  const tilt = tiltSeries(label);
  const baselineDistance = between(35, 220);
  const baselineBpm = between(66, 106);
  const baselineLight = between(8, 96);
  const samples = tilt.map((tiltDeg, sampleIndex) => {
    const pulseOk = random() >= 0.04;
    const distanceValid = random() >= 0.05;
    const lightValid = random() >= 0.02;
    return {
      node_id: 1,
      seq: seqStart + sampleIndex,
      distance_cm: distanceValid ? round(bounded(baselineDistance + between(-15, 15), 2, 400)) : 'invalid',
      bpm: pulseOk ? Math.round(bounded(baselineBpm + between(-6, 6), 40, 200)) : null,
      pulse_ok: pulseOk,
      light_pct: lightValid ? Math.round(bounded(baselineLight + between(-7, 7), 0, 100)) : null,
      tilt_deg: tiltDeg,
    };
  });
  return {
    window_id: `SIM-${String(windowNumber).padStart(4, '0')}`,
    split: index < 70 ? 'train' : index < 85 ? 'validation' : 'test',
    origin_kind: 'simulated',
    node_id: 1,
    seq_start: seqStart,
    seq_end: seqStart + samplesPerWindow - 1,
    sample_interval_ms: sampleIntervalMs,
    label,
    samples,
  };
}

const windows = [];
for (const label of labels) {
  for (let index = 0; index < windowsPerLabel; index++) {
    windows.push(makeWindow(label, index, windows.length + 1));
  }
}
// Mix class order in the files; keep each six-reading window intact.
for (let index = windows.length - 1; index > 0; index--) {
  const swap = Math.floor(random() * (index + 1));
  [windows[index], windows[swap]] = [windows[swap], windows[index]];
}

const columns = ['window_id', 'split', 'origin_kind', 'node_id', 'seq_start', 'seq_end', 'sample_interval_ms', 'label'];
for (const field of ['tilt_deg', 'distance_cm', 'distance_valid', 'bpm', 'pulse_ok', 'light_pct', 'light_valid']) {
  for (let index = 0; index < samplesPerWindow; index++) columns.push(`${field}_${index}`);
}
const rows = windows.map((window) => {
  const row = { ...window };
  delete row.samples;
  for (let index = 0; index < samplesPerWindow; index++) {
    const sample = window.samples[index];
    row[`tilt_deg_${index}`] = sample.tilt_deg;
    row[`distance_cm_${index}`] = sample.distance_cm === 'invalid' ? '' : sample.distance_cm;
    row[`distance_valid_${index}`] = sample.distance_cm === 'invalid' ? 0 : 1;
    row[`bpm_${index}`] = sample.bpm ?? '';
    row[`pulse_ok_${index}`] = sample.pulse_ok ? 1 : 0;
    row[`light_pct_${index}`] = sample.light_pct ?? '';
    row[`light_valid_${index}`] = sample.light_pct == null ? 0 : 1;
  }
  return columns.map((column) => row[column]).join(',');
});

mkdirSync(outputDirectory, { recursive: true });
writeFileSync(new URL('../mock-data/sensor_windows.csv', import.meta.url), `${columns.join(',')}\n${rows.join('\n')}\n`);
writeFileSync(new URL('../mock-data/sensor_windows.jsonl', import.meta.url), `${windows.map((window) => JSON.stringify(window)).join('\n')}\n`);
console.log(`Generated ${windows.length} synthetic windows (${windows.length * samplesPerWindow} readings) in dashboard/hosted-site/mock-data/`);
