export const maxLayers = 8;
export const maxFrames = 32;
export const attributes = ['Intensity', 'Red', 'Green', 'Blue', 'White'];
export const curves = ['Linear', 'Smooth', 'Ease In', 'Ease Out', 'Snap'];
function wrap(value) {
  const phase = value % 1;
  return phase < 0 ? phase + 1 : phase;
}
const bounded = (value, min, max, fallback) => Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;

export function normalizeShape(source, legacy = [0, 100]) {
  const old = Array.isArray(legacy) && legacy.length ? legacy.slice(0, maxFrames) : [0, 100];
  const layers = Array.isArray(source?.layers) && source.layers.length
    ? source.layers.slice(0, maxLayers) : [{beats: old.length, frames: old.map(value => ({value}))}];
  return {
    fixtures: Array.isArray(source?.fixtures) ? [...new Set(source.fixtures.filter(id => typeof id === 'string'))] : [],
    layers: layers.map(layer => {
      const frames = Array.isArray(layer?.frames) && layer.frames.length ? layer.frames.slice(0, maxFrames) : [{value: 0}];
      const ordered = frames.map((frame, index) => ({
        at: index === 0 ? 0 : bounded(frame?.at, 0, 0.999, index / frames.length),
        value: bounded(frame?.value, 0, 100, 0),
        width: bounded(frame?.width, 0, 100, 100),
        midpoint: bounded(frame?.midpoint, 1, 99, 50),
        curve: curves.includes(frame?.curve) ? frame.curve : 'Linear',
      })).sort((a, b) => a.at - b.at);
      for (let index = 1; index < ordered.length; index++) {
        ordered[index].at = bounded(ordered[index].at, ordered[index - 1].at + 0.001,
          1 - (ordered.length - index) * 0.001, index / ordered.length);
      }
      return {
        attribute: attributes.includes(layer?.attribute) ? layer.attribute : 'Intensity',
        enabled: layer?.enabled !== false,
        beats: bounded(layer?.beats, 0.125, 128, 1),
        cycles: Math.round(bounded(layer?.cycles, 0, 999, 0)),
        offset: bounded(layer?.offset, 0, 360, 0),
        spread: bounded(layer?.spread, 0, 360, 0),
        overlap: bounded(layer?.overlap, 0, 100, 100),
        frames: ordered,
      };
    }),
  };
}

export function frameBounds(frames, index) {
  if (!index) return [0, 0];
  const earlier = frames[index - 1].at;
  const later = frames[index + 1]?.at ?? 1;
  const gap = Math.min(0.001, Math.max(0, later - earlier) / 2);
  return [earlier + gap, Math.min(0.999, later - gap)];
}

export function sampleFrames(frames, phase) {
  const position = wrap(Number.isFinite(phase) ? phase : 0);
  let index = frames.length - 1;
  while (index > 0 && frames[index].at > position) index--;
  const frame = frames[index];
  const next = frames[(index + 1) % frames.length];
  const span = (index === frames.length - 1 ? 1 : next.at) - frame.at;
  if (frame.curve === 'Snap' || frame.width === 0 || span <= 0) return frame.value;
  const t = Math.min(1, (position - frame.at) / (span * frame.width / 100));
  const mid = frame.midpoint / 100;
  let mix = t < mid ? 0.5 * t / mid : 0.5 + 0.5 * (t - mid) / (1 - mid);
  if (frame.curve === 'Smooth') mix *= mix * (3 - 2 * mix);
  if (frame.curve === 'Ease In') mix *= mix;
  if (frame.curve === 'Ease Out') mix = 1 - (1 - mix) ** 2;
  return frame.value + (next.value - frame.value) * mix;
}

export function sampleLayer(layer, beats, index = 0, count = 1) {
  if (!layer.enabled || !Number.isFinite(beats) || beats < 0) return null;
  const spread = layer.spread / 360;
  const phase = beats / layer.beats;
  const stagger = count > 1 ? index * spread * (1 - layer.overlap / 100) / (count - 1) : 0;
  const localPhase = phase - stagger;
  if ((layer.cycles && localPhase >= layer.cycles) || localPhase < 0) return null;
  const fixtureOffset = count > 1 ? index * spread * layer.overlap / 100 / (count - 1) : 0;
  return sampleFrames(layer.frames, localPhase + layer.offset / 360 - fixtureOffset);
}

export function sampleShape(layers, beats, index, count) {
  const levels = {};
  for (const layer of layers) {
    const value = sampleLayer(layer, beats, index, count);
    if (value !== null) levels[layer.attribute] = value;
  }
  return levels;
}

export function isShapeComplete(layers, beats, count) {
  return layers.every(layer => !layer.enabled || (layer.cycles > 0 &&
    beats >= layer.beats * (layer.cycles + (count > 1 ? layer.spread / 360 * (1 - layer.overlap / 100) : 0))));
}

export class ShapeTransport {
  beats = 0;
  running = false;
  lastTime = null;

  play(now) {
    if (this.running) return;
    this.running = true;
    this.lastTime = now;
  }

  tick(now, bpm) {
    if (!this.running || !Number.isFinite(now) || !Number.isFinite(bpm) || now < this.lastTime) return this.beats;
    this.beats += (now - this.lastTime) * Math.max(0, bpm) / 60000;
    this.lastTime = now;
    return this.beats;
  }

  pause(now, bpm) {
    this.tick(now, bpm);
    this.running = false;
    this.lastTime = null;
  }

  stop() {
    this.running = false;
    this.lastTime = null;
    this.beats = 0;
  }
}
