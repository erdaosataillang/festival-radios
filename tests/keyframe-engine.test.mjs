import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeShape, sampleFrames, sampleLayer, sampleShape, isShapeComplete,
  ShapeTransport, maxFrames, maxLayers, frameBounds} from '../Lightingconsole/keyframe-engine.mjs';

const layer = (options = {}) => normalizeShape({layers:[{frames:[{value:0},{value:100}], ...options}]}).layers[0];
const closeTo = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, actual + ' ≠ ' + expected);

test('legacy frames retain evenly spaced timing and the original beat count', () => {
  const [migrated] = normalizeShape(null, [0, 50, 100]).layers;
  assert.equal(migrated.beats, 3);
  closeTo(sampleFrames(migrated.frames, 1 / 6), 25);
  closeTo(sampleFrames(migrated.frames, 5 / 6), 50);
  closeTo(sampleFrames(migrated.frames, 1), 0);
  closeTo(sampleFrames(migrated.frames, -1 / 6), 50);
});

test('each curve reaches frame values and supports hold width and midpoint', () => {
  for (const curve of ['Linear','Smooth','Ease In','Ease Out','Snap']) {
    const frames = layer({frames:[{value:20,curve,width:30,midpoint:25},{value:80,at:0.4}]}).frames;
    assert.equal(sampleFrames(frames, 0), 20);
    assert.equal(sampleFrames(frames, 0.4), 80);
    assert.equal(sampleFrames(frames, 0.35), curve === 'Snap' ? 20 : 80);
  }
  const frames = layer({frames:[{value:20,width:50,midpoint:25},{value:80}]}).frames;
  closeTo(sampleFrames(frames, 0.0625), 50);
  assert.equal(sampleFrames(layer({frames:[{value:42}]}).frames, 0.999), 42);
});

test('fixture order, spread, offset and finite cycles release each fixture safely', () => {
  const first = layer({beats:2, cycles:2, spread:180, overlap:0});
  assert.equal(sampleLayer(first, .5, 1, 2), null);
  assert.equal(sampleLayer(first, 1, 1, 2), 0);
  assert.equal(sampleLayer(first, 4, 0, 2), null);
  assert.notEqual(sampleLayer(first, 4, 1, 2), null);
  assert.equal(isShapeComplete([first], 4, 2), false);
  assert.equal(isShapeComplete([first], 5, 2), true);
  const overlaid = layer({attribute:'Red', spread:180, offset:90});
  assert.deepEqual(sampleShape([overlaid], 0, 0, 2), {Red:50});
  assert.deepEqual(sampleShape([overlaid], 0, 1, 2), {Red:50});
  assert.deepEqual(sampleShape([overlaid, layer({attribute:'Red', enabled:false})], 0, 0, 1), {Red:50});
});

test('clock preserves elapsed time, rate changes and pauses, and resets on Stop', () => {
  const clock = new ShapeTransport();
  clock.play(1000);
  assert.equal(clock.tick(2500, 120), 3);
  assert.equal(clock.tick(3500, 0), 3);
  clock.pause(4000, 60);
  assert.equal(clock.tick(9300, 120), 3.5);
  clock.play(9300);
  assert.equal(clock.tick(9800, 120), 4.5);
  assert.equal(clock.tick(9700, 120), 4.5);
  clock.stop();
  assert.equal(clock.tick(9900, 400), 0);
  assert.equal(clock.running, false);
});

test('malformed keyframes are bounded, ordered and sample to finite values', () => {
  const unsafe = {fixtures:[null,'id','id'], layers:Array.from({length:40}, () => ({
    attribute:'invalid', beats:Infinity, cycles:-7, frames:Array.from({length:80}, (_, index) =>
      ({value:index % 2 ? Infinity : -50, at:0.999, midpoint:1000, width:-12})),
  }))};
  const result = normalizeShape(unsafe);
  assert.deepEqual(result.fixtures, ['id']);
  assert.equal(result.layers.length,maxLayers);
  const frames = result.layers[0].frames;
  assert.equal(frames.length,maxFrames);
  assert.equal(frames[0].at,0);
  assert.ok(frames.every((frame,index) => index === 0 || frame.at > frames[index-1].at));
  for (let index = 1; index < frames.length; index++) {
    const [min,max] = frameBounds(frames,index);
    assert.ok(min <= max + 1e-12);
  }
  for (const phase of [NaN, Infinity, ...Array.from({length:200}, (_, index)=>index/100)]) {
    const value = sampleFrames(frames,phase);
    assert.ok(Number.isFinite(value) && value >= 0 && value <= 100);
  }
});
