import { attributes, curves, frameBounds, isShapeComplete, maxFrames, maxLayers, normalizeShape,
  sampleFrames, sampleShape, ShapeTransport } from './keyframe-engine.mjs?v=1';

const field = (key, label, min, max, step = 1) => ({key, label, min, max, step});
const layerFields = [
  {key:'attribute', label:'Attribute', options:attributes},
  field('beats', 'Beats per Cycle', 0.125, 128, 0.125),
  field('cycles', 'Cycles (0 = Loop)', 0, 999),
  field('offset', 'Phase Offset °', 0, 360),
  field('spread', 'Spread °', 0, 360),
  field('overlap', 'Fixture Overlap %', 0, 100),
  {key:'enabled', label:'Preview Layer', checkbox:true},
];
const frameFields = [
  field('value', 'Value %', 0, 100),
  field('width', 'Fade Width %', 0, 100),
  field('midpoint', 'Midpoint %', 1, 99),
  {key:'curve', label:'Curve', options:curves},
];
const colorAttributes = ['Red', 'Green', 'Blue'];
const allowed = {
  dimmer: ['Intensity'], rgb: ['Red', 'Green', 'Blue'],
  rgbw: ['Red', 'Green', 'Blue', 'White'], custom: [],
};

export function mountKeyframeEditor({slot, rate, save, active, onControlsChanged}) {
  const $ = id => document.getElementById(id);
  const on = (id, event, listener) => $(id).addEventListener(event, listener);
  const transport = new ShapeTransport();
  const graph = $('shapeGraph');
  const ctx = graph.getContext('2d');
  let fixtures = [], targets = [], config, slotConfig, layerIndex = 0, frameIndex = null;
  let color = [255, 255, 255];
  let recording = null, scheduled = null, lastBpm = 0, showOutput = false;
  let drag = null;
  const layer = () => config.layers[layerIndex];
  const bpm = () => slotConfig.bpm * rate(slotConfig) / 100;
  const status = message => { $('shapeStatus').textContent = message; };

  function write() {
    slotConfig.keyframes = config;
    save();
  }
  function button(text, selected, action) {
    const control = document.createElement('button');
    control.type = 'button';
    control.textContent = text;
    control.setAttribute('aria-pressed', String(selected));
    control.addEventListener('click', action);
    return control;
  }
  function selectOption(select, labels) {
    for (const label of labels) select.add(new Option(label, label));
  }
  function renderTree() {
    $('shapeLayers').replaceChildren(...config.layers.map((item, index) =>
      button('Layer ' + (index + 1) + ' · ' + item.attribute, index === layerIndex && frameIndex === null, () => {
        layerIndex = index;
        frameIndex = null;
        render();
      })));
    const item = layer();
    const list = recording ?? item.frames;
    $('frames').replaceChildren(...list.map((frame, index) =>
      button('Frame ' + (index + 1) + ' · ' + (frame.rgb ? colorHex(frame.rgb) : Math.round(frame.value) + '%'), index === frameIndex && recording === null, () => {
        if (recording) return;
        frameIndex = index;
        render();
      })));
    $('addShapeLayer').disabled = Boolean(recording) || config.layers.length >= maxLayers;
    $('addFrame').disabled = Boolean(recording) || item.frames.length >= maxFrames;
    $('removeShapeItem').disabled = Boolean(recording) || (frameIndex === null ? config.layers.length <= 1 : item.frames.length <= 1);
    onControlsChanged();
  }
  function renderFields() {
    const selectedLayer = layer();
    const target = frameIndex === null ? selectedLayer : selectedLayer.frames[frameIndex];
    const fields = frameIndex === null ? layerFields : [
      field('at', 'Start Time %', 0, 99.9, 0.1), ...frameFields,
    ];
    $('shapePropertyTitle').textContent = frameIndex === null ? 'Layer ' + (layerIndex + 1) : 'Frame ' + (frameIndex + 1);
    $('shapeFields').replaceChildren(...fields.map(({key, label, min, max, step, options, checkbox}) => {
      const wrapper = document.createElement('label');
      wrapper.textContent = label;
      const input = document.createElement(options ? 'select' : 'input');
      input.setAttribute('aria-label', label);
      if (options) selectOption(input, options);
      else if (checkbox) input.type = 'checkbox';
      else Object.assign(input, {type:'number', min, max, step});
      if (checkbox) input.checked = target[key];
      else input.value = key === 'at' ? Number((target.at * 100).toFixed(1)) : target[key];
      input.disabled = Boolean(recording) || (key === 'at' && frameIndex === 0);
      input.addEventListener('change', () => {
        if (checkbox) target[key] = input.checked;
        else if (options) target[key] = input.value;
        else if (key === 'at' && Number.isFinite(input.valueAsNumber)) moveFrame(frameIndex, input.valueAsNumber / 100);
        else if (Number.isFinite(input.valueAsNumber)) target[key] = Math.max(min, Math.min(max, input.valueAsNumber));
        write();
        render();
      });
      if (!options && !checkbox) {
        const slider = document.createElement('input');
        Object.assign(slider, {type:'range', min, max, step, value:input.value, disabled:input.disabled});
        slider.setAttribute('aria-label', label + ' slider');
        slider.addEventListener('input', () => { input.value = slider.value; });
        slider.addEventListener('change', () => input.dispatchEvent(new Event('change')));
        wrapper.append(slider);
      }
      wrapper.append(input);
      return wrapper;
    }));
  }
  function selectedFixtures() {
    const byId = new Map(fixtures.map(fixture => [fixture.id, fixture]));
    const selected = config.fixtures.map(id => byId.get(id)).filter(Boolean);
    return selected.length ? selected : [{id:'preview', name:'Preview', type:null}];
  }
  function renderFixtures() {
    const selection = config.fixtures;
    $('shapeFixtures').replaceChildren(...fixtures.map(fixture => {
      const index = selection.indexOf(fixture.id);
      return button((index >= 0 ? (index + 1) + ' · ' : '') + fixture.name, index >= 0, () => {
        stop();
        config.fixtures = index >= 0 ? selection.filter(id => id !== fixture.id) : [...selection, fixture.id];
        write();
        renderFixtures();
      });
    }));
    targets = selectedFixtures();
    $('shapeOutput').replaceChildren(...targets.map(fixture => {
      const item = document.createElement('output');
      item.textContent = fixture.name + ' —';
      return item;
    }));
    updateOutput();
  }
  function updateOutput() {
    [...$('shapeOutput').children].forEach((output, index) => {
      const fixture = targets[index];
      if (!fixture) return;
      const values = showOutput ? sampleShape(config.layers, transport.beats, index, targets.length) : {};
      const visible = fixture.type ? allowed[fixture.type] ?? [] : attributes;
      const summary = visible.filter(attribute => Object.hasOwn(values, attribute))
        .map(attribute => attribute + ' ' + Math.round(values[attribute]) + '%');
      const text = fixture.name + ' · ' + (summary.join(' / ') || '—');
      if (output.value !== text) output.value = text;
    });
  }
  function draw() {
    if (!ctx || !config) return;
    const width = graph.clientWidth, height = graph.clientHeight;
    if (!width || !height) return;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const pixelsWide = Math.round(width * ratio), pixelsHigh = Math.round(height * ratio);
    if (graph.width !== pixelsWide || graph.height !== pixelsHigh) {
      graph.width = pixelsWide;
      graph.height = pixelsHigh;
    }
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, width, height);
    const plotWidth = width - 16, plotHeight = height - 16;
    const x = value => 8 + value * plotWidth;
    const y = value => 8 + (1 - value / 100) * plotHeight;
    ctx.strokeStyle = '#53575d';
    ctx.beginPath();
    for (let grid = 0; grid <= 4; grid++) {
      ctx.moveTo(x(grid / 4), 8); ctx.lineTo(x(grid / 4), height - 8);
      ctx.moveTo(8, y(grid * 25)); ctx.lineTo(width - 8, y(grid * 25));
    }
    ctx.stroke();
    if (!recording) {
      const item = layer();
      ctx.beginPath();
      for (let index = 0; index <= 160; index++) {
        const phase = Math.min(index / 160, 0.999999);
        const point = [x(index / 160), y(sampleFrames(item.frames, phase))];
        if (index) ctx.lineTo(...point); else ctx.moveTo(...point);
      }
      ctx.strokeStyle = '#649df0';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.lineWidth = 1;
      item.frames.forEach((frame, index) => {
        ctx.beginPath();
        ctx.arc(x(frame.at), y(frame.value), index === frameIndex ? 5 : 3, 0, 2 * Math.PI);
        ctx.fillStyle = index === frameIndex ? '#ffcf6f' : '#d8edff';
        ctx.fill();
      });
      if (showOutput) {
        const cursor = x((transport.beats / item.beats + item.offset / 360) % 1);
        ctx.beginPath(); ctx.moveTo(cursor, 5); ctx.lineTo(cursor, height - 5);
        ctx.strokeStyle = '#ffcf6f';
        ctx.stroke();
      }
    }
  }
  function controls() {
    $('shapePlay').textContent = transport.running ? 'Pause' : 'Preview';
    $('shapePlay').disabled = Boolean(recording);
    $('shapeStop').disabled = !showOutput;
    $('shapeReadout').value = transport.running ? bpm().toFixed(1) + ' BPM' : showOutput ? 'Paused' : 'Stopped';
    onControlsChanged();
  }
  function stop() {
    transport.stop();
    showOutput = false;
    if (scheduled !== null) cancelAnimationFrame(scheduled);
    scheduled = null;
    if (config) { updateOutput(); draw(); controls(); }
  }
  function animate(now) {
    scheduled = null;
    if (!active() || document.hidden) { stop(); return; }
    const elapsedBeats = transport.tick(now, lastBpm);
    lastBpm = bpm();
    const readout = lastBpm.toFixed(1) + ' BPM';
    if ($('shapeReadout').value !== readout) $('shapeReadout').value = readout;
    if (isShapeComplete(config.layers, elapsedBeats, targets.length)) {
      stop();
      status('Preview complete');
      return;
    }
    updateOutput();
    draw();
    scheduled = requestAnimationFrame(animate);
  }
  function render() {
    $('shapeRecording').hidden = recording === null;
    $('shapeCreate').disabled = Boolean(recording);
    $('finishFrames').disabled = !recording?.length;
    $('recordFrame').disabled = (recording?.length ?? 0) >= maxFrames;
    $('recordAttribute').disabled = Boolean(recording?.length);
    updateRecordColor();
    renderTree();
    renderFields();
    renderFixtures();
    draw();
    controls();
  }
  function sync() {
    stop();
    slotConfig = slot();
    if (!Number.isFinite(slotConfig.bpm) || slotConfig.bpm < 1 || slotConfig.bpm > 400) slotConfig.bpm = 120;
    config = normalizeShape(slotConfig.keyframes, slotConfig.frames);
    layerIndex = 0;
    frameIndex = null;
    recording = null;
    $('bpm').value = slotConfig.bpm;
    status('');
    render();
  }
  function moveFrame(index, position) {
    const [min, max] = frameBounds(layer().frames, index);
    layer().frames[index].at = Math.max(min, Math.min(max, Math.round(position * 1000) / 1000));
  }
  on('bpm', 'change', () => {
    const input = $('bpm');
    if (Number.isFinite(input.valueAsNumber)) slotConfig.bpm = Math.max(1, Math.min(400, input.valueAsNumber));
    input.value = slotConfig.bpm;
    save();
  });
  on('shapePlay', 'click', () => {
    if (recording || !active()) return;
    const now = performance.now();
    if (transport.running) {
      transport.pause(now, lastBpm);
      if (scheduled !== null) cancelAnimationFrame(scheduled);
      scheduled = null;
    } else {
      status('');
      showOutput = true;
      lastBpm = bpm();
      transport.play(now);
      scheduled = requestAnimationFrame(animate);
    }
    updateOutput();
    draw();
    controls();
  });
  on('shapeStop', 'click', stop);
  function colorHex(rgb) {
    return '#' + rgb.map(value => value.toString(16).padStart(2, '0')).join('').toUpperCase();
  }
  function updateRecordColor() {
    const useColor = $('recordAttribute').value === 'Color';
    $('recordValueLabel').hidden = useColor;
    $('recordReadout').hidden = useColor;
    $('recordColor').hidden = !useColor;
    $('recordColor').value = colorHex(color);
    $('recordColor').style.setProperty('--record-color', colorHex(color));
  }
  selectOption($('recordAttribute'), [...attributes, 'Color']);
  on('recordAttribute', 'change', updateRecordColor);
  on('shapeCreate', 'click', () => {
    stop();
    recording = [];
    $('recordAttribute').value = layer().attribute;
    status('Add Frame で値を記録し、Finish Recording Frames で確定します。');
    render();
  });
  on('recordValue', 'input', () => { $('recordReadout').value = $('recordValue').value + '%'; });
  on('recordFrame', 'click', () => {
    if (!recording || recording.length >= maxFrames) return;
    recording.push($('recordAttribute').value === 'Color' ? {rgb:[...color]} : {value:Number($('recordValue').value)});
    render();
  });
  on('finishFrames', 'click', () => {
    if (!recording?.length) return;
    const attribute = $('recordAttribute').value;
    const layers = attribute === 'Color'
      ? colorAttributes.map((channel, index) => ({attribute:channel, beats:recording.length,
        frames:recording.map(frame => ({value:frame.rgb[index] / 255 * 100}))}))
      : [{attribute, beats:recording.length, frames:recording}];
    config = normalizeShape({fixtures:config.fixtures, layers});
    layerIndex = 0;
    frameIndex = null;
    recording = null;
    write();
    status('Key Frame Shape を保存しました。');
    render();
  });
  on('cancelFrames', 'click', () => { recording = null; status(''); render(); });
  on('addShapeLayer', 'click', () => {
    if (recording || config.layers.length >= maxLayers) return;
    const attribute = attributes.find(value => !config.layers.some(item => item.attribute === value)) ?? 'Intensity';
    config.layers.push(normalizeShape({layers:[{attribute}]}).layers[0]);
    layerIndex = config.layers.length - 1;
    frameIndex = null;
    write();
    render();
  });
  on('addFrame', 'click', () => {
    if (recording || layer().frames.length >= maxFrames) return;
    const frames = layer().frames;
    const start = frameIndex ?? frames.length - 1;
    const current = frames[start], nextTime = frames[start + 1]?.at ?? 1;
    if (nextTime - current.at < 0.002) { status('この区間にフレームを追加できる空きがありません。'); return; }
    const at = (current.at + nextTime) / 2;
    frames.splice(start + 1, 0, {...current, at, value:sampleFrames(frames, at)});
    frameIndex = start + 1;
    write();
    render();
  });
  on('removeShapeItem', 'click', () => {
    if (recording) return;
    if (frameIndex === null) {
      if (config.layers.length <= 1) return;
      config.layers.splice(layerIndex, 1);
      layerIndex = Math.min(layerIndex, config.layers.length - 1);
    } else {
      if (layer().frames.length <= 1) return;
      layer().frames.splice(frameIndex, 1);
      layer().frames[0].at = 0;
      frameIndex = null;
    }
    write();
    render();
  });
  on('shapeGraph', 'pointerdown', event => {
    if (recording || !event.isPrimary || event.button !== 0) return;
    const bounds = graph.getBoundingClientRect();
    const index = layer().frames.findIndex(frame => Math.hypot(
      event.clientX - bounds.left - 8 - frame.at * (bounds.width - 16),
      event.clientY - bounds.top - 8 - (1 - frame.value / 100) * (bounds.height - 16)) <= 13);
    if (index < 0) return;
    frameIndex = index;
    if (index > 0) {
      drag = {config, index, start:layer().frames[index].at, pointer:event.pointerId};
      graph.setPointerCapture(event.pointerId);
    }
    render();
  });
  on('shapeGraph', 'pointermove', event => {
    if (drag?.pointer !== event.pointerId || drag.config !== config) return;
    const bounds = graph.getBoundingClientRect();
    if (bounds.width <= 16) return;
    moveFrame(drag.index, (event.clientX - bounds.left - 8) / (bounds.width - 16));
    draw();
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) on('shapeGraph', type, event => {
    if (drag?.pointer !== event.pointerId) return;
    const original = drag;
    drag = null;
    if (original.config !== config) return;
    if (type === 'pointerup') write();
    else layer().frames[original.index].at = original.start;
    renderFields();
    draw();
  });
  new ResizeObserver(draw).observe(graph);
  document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });
  return {sync, stop, setColor(rgb) {
    if (!Array.isArray(rgb) || rgb.length !== 3 || rgb.some(value => !Number.isInteger(value) || value < 0 || value > 255)) return;
    color = [...rgb];
    updateRecordColor();
  }, setFixtures(items) {
    const filtered = Array.isArray(items) ? items.filter(item => typeof item?.id === 'string' && typeof item?.name === 'string') : [];
    if (filtered.length === fixtures.length && filtered.every((item, index) =>
      item.id === fixtures[index].id && item.name === fixtures[index].name && item.type === fixtures[index].type)) return;
    fixtures = filtered;
    if (config) { stop(); renderFixtures(); }
  }};
}
