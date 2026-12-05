export const WINDOW_SIZE = 6;

// One model input is six successive cane tilt readings, not six repeated polls of one seq.
export function tiltFeatures(samples) {
  if (!Array.isArray(samples) || samples.length !== WINDOW_SIZE) return null;
  const tilt = samples.map((sample) => typeof sample === 'number' ? sample : sample?.tilt_deg);
  if (tilt.some((value) => typeof value !== 'number' || !Number.isFinite(value) || Math.abs(value) > 180)) return null;
  const magnitude = tilt.map((value) => Math.abs(value) / 90);
  const changes = tilt.slice(1).map((value, index) => Math.abs(value - tilt[index]) / 90);
  const startToEnd = Math.abs(tilt.at(-1) - tilt[0]) / 90;
  const range = (Math.max(...tilt) - Math.min(...tilt)) / 90;
  return [...magnitude, ...changes, startToEnd, range];
}
