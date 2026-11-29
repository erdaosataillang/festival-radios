import { observeButtonGrid } from './fit-buttons.mjs?v=fit-1';
import { playbackPage, playbackLevel, readPlayback, shapeValue, readApcFader } from './protocol.mjs?v=apc-faders-1';

const element = id => document.getElementById(id);
const on = (id, event, handler) => element(id).addEventListener(event, handler);
const option = (value, label) => new Option(label, value);
const percent = value => Math.round(value * 100 / 127) + '%';
const pages = Array.from({ length: 40 }, () => new Uint8Array(15));
const logLines = [];
const storageKey = 'code-playback-studio-v1';
let settings = { slots: {}, rates: [100, 100, 100, 100] };
try {
  const saved = JSON.parse(localStorage.getItem(storageKey));
  if (saved?.slots && Array.isArray(saved.rates) && saved.rates.length === 4) settings = saved;
} catch {
  // The studio also works when browser storage is unavailable.
}
function save() {
  try {
    localStorage.setItem(storageKey, JSON.stringify(settings));
  } catch {
    message('ブラウザに設定を保存できません。');
  }
}

let currentPage = 0;
let workspace = 'liveDeck';
const cueTiles = [];
const activeKeys = [];
let selectedInput;
let access;
let devicePage = null;
const channel = () => Number(element('channel').value);
const output = () => access?.outputs.get(element('midiOut').value);
function message(value) {
  element('message').textContent = value;
  element('deskMessage').textContent = value;
}

function log(direction, bytes) {
  const hex = Array.from(bytes, byte => byte.toString(16).toUpperCase().padStart(2, '0')).join(' ');
  logLines.push(new Date().toLocaleTimeString('ja-JP') + '  ' + direction + '  ' + hex);
  if (logLines.length > 100) logLines.shift();
  const view = element('log');
  view.textContent = logLines.join('\n');
  view.scrollTop = view.scrollHeight;
}
function updateMode() {
  const armed = element('arm').checked;
  element('mode').textContent = armed ? 'MIDI LIVE' : 'MIDI OFF';
  element('mode').dataset.live = String(armed);
}
function disarm() {
  element('arm').checked = false;
  devicePage = null;
  updateMode();
  message('MIDI出力 OFF');
}
function send(bytes) {
  if (!element('arm').checked) {
    log('PREVIEW', bytes);
    return false;
  }
  try {
    const port = output();
    if (port?.state !== 'connected') throw new Error('出力ポートが未接続です。');
    port.send(bytes);
    log('TX', bytes);
    return true;
  } catch (error) {
    disarm();
    message('MIDI送信を停止しました。' + error.message);
    return false;
  }
}

function slotSettings(slot) {
  const key = currentPage + ':' + slot;
  return settings.slots[key] ??= { name: '', rate: '', bpm: 120, frames: [0, 100] };
}
function showLevel(slot) {
  const value = pages[currentPage][slot];
  const tile = cueTiles[slot];
  tile.classList.toggle('is-running', value > 0);
  tile.querySelector('output').value = percent(value);
  const key = activeKeys[slot];
  key.hidden = value === 0;
  key.querySelector('output').value = percent(value);
  const total = pages[currentPage].filter(Boolean).length;
  element('activeCount').value = total + ' ACTIVE';
  if (slot === selectedSlot()) updateSoftkeys();
}
function setLevel(slot, level) {
  if (element('arm').checked && (devicePage !== currentPage || !send(playbackLevel(channel(), slot, level)))) {
    showLevel(slot);
    if (element('arm').checked) message('Go Pageで送信先ページを確定してください。');
    return;
  }
  if (!element('arm').checked) send(playbackLevel(channel(), slot, level));
  pages[currentPage][slot] = level;
  showLevel(slot);
}
function showPage(page) {
  currentPage = page;
  element('activePage').value = pageNumber(page);
  updatePageGrid();
  element('page').value = page;
  navigateButtons();
  cueTiles.forEach((_, slot) => {
    showLegend(slot);
    showLevel(slot);
  });
  showShape();
  updateSelection();
}
function navigateButtons() {
  const page = Number(element('page').value);
  element('previous').disabled = page === 0;
  element('next').disabled = page === 39;
  updateSoftkeys();
}
function choosePage(offset) {
  element('page').value = Number(element('page').value) + offset;
  navigateButtons();
}

for (let page = 0; page < 40; page++) element('page').add(option(page, page + 1));
for (let index = 0; index < 16; index++) element('channel').add(option(index, index + 1));
for (let slot = 0; slot < 15; slot++) {
  const label = 'PB ' + String(slot + 1).padStart(2, '0');
  element('shapeSlot').add(option(slot, label));

  const tile = document.createElement('button');
  tile.type = 'button';
  tile.className = 'cue-tile';
  tile.innerHTML = '<span class="cue-index"></span><strong></strong><output></output>';
  tile.querySelector('.cue-index').textContent = label;
  tile.addEventListener('click', () => selectPlayback(slot));
  const activeKey = document.createElement('button');
  activeKey.type = 'button';
  activeKey.className = 'active-key';
  activeKey.innerHTML = '<span></span><output></output>';
  activeKey.addEventListener('click', () => {
    openWorkspace('liveDeck');
    selectPlayback(slot);
  });
  activeKeys.push(activeKey);
  element('activeCues').append(activeKey);
  cueTiles.push(tile);
  element('cueGrid').append(tile);
}
if (window.frameElement) {
  document.documentElement.dataset.embedded = '';
  observeButtonGrid(element('pageGrid'), document.documentElement, [104, 65]);
  observeButtonGrid(element('cueGrid'), document.documentElement, [104, 65]);
}
const cueRate = element('cueRate');
cueRate.add(option('', '割当なし'));
for (let index = 0; index < 4; index++) cueRate.add(option(index, 'Rate ' + (index + 1)));
on('cueName', 'change', () => {
  const slot = selectedSlot();
  slotSettings(slot).name = element('cueName').value.trim();
  showLegend(slot);
  updateSelection();
  save();
});
on('cueRate', 'change', () => {
  slotSettings(selectedSlot()).rate = cueRate.value;
  save();
});
on('previous', 'click', () => choosePage(-1));
on('next', 'click', () => choosePage(1));
on('page', 'change', navigateButtons);
on('goPage', 'click', () => goToPage(Number(element('page').value)));

function goToPage(page) {
  const armed = element('arm').checked;
  if (send(playbackPage(channel(), page))) {
    devicePage = page;
    message('ページ ' + (page + 1) + ' の切替を送信しました。');
  } else if (armed) {
    return;
  } else {
    message('MIDI出力 OFF');
  }
  showPage(page);
}

const pageNumber = page => 'PAGE ' + String(page + 1).padStart(2, '0');
const pageLabels = settings.pageLabels ??= {};
const pageTiles = [];
const legendDialog = element('legendDialog');
const legendMode = element('editLegends');
const colors = {
  '': ['色なし', ''],
  red: ['赤', '#ef6a59'],
  amber: ['アンバー', '#f1b556'],
  yellow: ['黄', '#f2de65'],
  green: ['緑', '#83d489'],
  cyan: ['水色', '#60d8df'],
  blue: ['青', '#78a8fa'],
  violet: ['紫', '#ad96f8'],
  pink: ['ピンク', '#ee8bc2'],
  white: ['白', '#f1f4f9'],
};
let editingPage = 0;

for (const id of ['pageColor', 'pageColor2']) {
  for (const [value, [label]] of Object.entries(colors)) element(id).add(option(value, label));
}
for (let page = 0; page < 40; page++) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'page-tile';
  button.innerHTML = '<span class="page-index"></span><span class="page-swatches" aria-hidden="true"><i></i><i></i></span><strong></strong>';
  button.querySelector('.page-index').textContent = String(page + 1).padStart(2, '0');
  button.addEventListener('click', () => {
    if (legendMode.getAttribute('aria-pressed') === 'true') editPageLabel(page);
    else goToPage(page);
  });
  pageTiles.push(button);
  element('pageGrid').append(button);
}

function updatePageGrid() {
  const label = pageLabels[currentPage]?.name;
  element('homePage').value = label ? pageNumber(currentPage) + ' · ' + label : pageNumber(currentPage);
  pageTiles.forEach((tile, page) => {
    const entry = pageLabels[page];
    tile.setAttribute('aria-pressed', String(page === currentPage));
    tile.setAttribute('aria-label', pageNumber(page) + (entry?.name ? ' ' + entry.name : ''));
    tile.querySelector('strong').textContent = entry?.name || 'Page ' + (page + 1);
    tile.querySelectorAll('i').forEach((swatch, index) => {
      const color = colors[entry?.colors?.[index]]?.[1];
      swatch.hidden = !color;
      swatch.style.backgroundColor = color || '';
    });
  });
}
function editPageLabel(page) {
  editingPage = page;
  const entry = pageLabels[page];
  element('legendTitle').textContent = pageNumber(page) + ' のラベル';
  element('pageLegend').value = entry?.name || '';
  element('pageColor').value = entry?.colors?.[0] || '';
  element('pageColor2').value = entry?.colors?.[1] || '';
  legendDialog.showModal();
}
on('legendForm', 'submit', event => {
  event.preventDefault();
  pageLabels[editingPage] = {
    name: element('pageLegend').value.trim(),
    colors: [element('pageColor').value, element('pageColor2').value],
  };
  save();
  updatePageGrid();
  legendDialog.close();
});
on('cancelLegend', 'click', () => legendDialog.close());
on('editLegends', 'click', () => {
  const editing = legendMode.getAttribute('aria-pressed') !== 'true';
  legendMode.setAttribute('aria-pressed', String(editing));
  legendMode.textContent = editing ? 'ラベル編集を終了' : 'ラベル編集';
  element('pageGrid').classList.toggle('editing', editing);
});
function showScreen(home, target) {
  element('pageHome').hidden = !home;
  element('operationDesk').hidden = home;
  element('homeJump').hidden = home;
  element('editLegends').hidden = !home;
  element('setupJump').hidden = !home;
  element('deckJump').hidden = !home;
  element('screenTitle').textContent = home ? 'Go Page' : 'Playback Studio';
  if (!home) openWorkspace(target);
  (home ? pageTiles[currentPage] : element('homeJump')).focus();
}
on('homeJump', 'click', () => showScreen(true));
on('setupJump', 'click', () => showScreen(false, 'midi'));
on('deckJump', 'click', () => showScreen(false, 'liveDeck'));

let apcInput;
function handleApcFader({data}) {
  if (window.frameElement?.closest('[hidden]') || data.length !== 3) return;
  const update = readApcFader(data, Number(element('apcBank').value));
  if (!update) return;
  const {slot, level} = update;
  element('apcStatus').value = 'PB ' + String(slot + 1).padStart(2, '0') + ' · ' + percent(level);
  setLevel(slot, level);
}
function attachApcInput() {
  apcInput?.removeEventListener('midimessage', handleApcFader);
  apcInput = access?.inputs.get(element('apcIn').value);
  apcInput?.addEventListener('midimessage', handleApcFader);
  element('apcStatus').value = apcInput ? 'APC入力待機中' : 'APC入力未選択';
}
on('apcIn', 'change', attachApcInput);
window.addEventListener('lighting-studio-suspend', disarm);

function refreshPorts() {
  for (const [id, ports] of [['midiIn', access.inputs], ['apcIn', access.inputs], ['midiOut', access.outputs]]) {
    const select = element(id);
    const previous = select.value;
    select.replaceChildren(option('', '選択なし'));
    for (const port of ports.values()) {
      if (port.state === 'connected') select.add(option(port.id, port.name || port.id));
    }
    if (Array.from(select.options).some(entry => entry.value === previous)) select.value = previous;
  }
  if (!output() && element('arm').checked) {
    disarm();
    message('出力ポートが切断されました。');
  }
  element('arm').disabled = !output();
  attachInput();
  attachApcInput();
}
function attachInput() {
  if (selectedInput) selectedInput.onmidimessage = null;
  selectedInput = access?.inputs.get(element('midiIn').value);
  if (selectedInput) selectedInput.onmidimessage = ({ data }) => {
    log('RX', data);
    const update = readPlayback(channel(), data);
    if (update?.page !== undefined) {
      if (devicePage !== update.page) devicePage = null;
      showPage(update.page);
    } else if (update?.slot !== undefined) {
      pages[currentPage][update.slot] = update.level;
      showLevel(update.slot);
    }
  };
}
on('connect', 'click', async () => {
  try {
    if (!navigator.requestMIDIAccess) throw new Error('Web MIDI対応ブラウザで開いてください。');
    const newAccess = await navigator.requestMIDIAccess();
    if (access) access.onstatechange = null;
    access = newAccess;
    disarm();
    access.onstatechange = refreshPorts;
    refreshPorts();
    message('接続するMIDIポートを選んでください。');
  } catch (error) {
    message('MIDI機器を検出できません。' + error.message);
  }
});
on('midiIn', 'change', attachInput);
on('midiOut', 'change', () => {
  disarm();
  element('arm').disabled = !output();
});
on('channel', 'change', disarm);
on('arm', 'change', () => {
  devicePage = null;
  updateMode();
  message(element('arm').checked ? 'MIDI出力 ON · ページを選択してください。' : 'MIDI出力 OFF');
});
const workspaceButtons = document.querySelectorAll('[data-workspace]');
function openWorkspace(id) {
  workspace = id;
  for (const button of workspaceButtons) {
    const active = button.dataset.workspace === id;
    button.setAttribute('aria-pressed', String(active));
    element(button.dataset.workspace).hidden = !active;
  }
  updateSoftkeys();
}
for (const button of workspaceButtons) {
  button.addEventListener('click', () => openWorkspace(button.dataset.workspace));
}

function selectedSlot() {
  return Number(element('shapeSlot').value);
}
function selectPlayback(slot) {
  element('shapeSlot').value = slot;
  showShape();
  updateSelection();
}
function showLegend(slot) {
  const legend = slotSettings(slot).name || 'Playback ' + (slot + 1);
  cueTiles[slot].querySelector('strong').textContent = legend;
  activeKeys[slot].querySelector('span').textContent = legend;
}
function updateSelection() {
  const selected = selectedSlot();
  cueTiles.forEach((tile, slot) => tile.setAttribute('aria-pressed', String(slot === selected)));
  const setting = slotSettings(selected);
  element('cueName').value = setting.name;
  cueRate.value = setting.rate;
  updateSoftkeys();
}
function updateSoftkeys() {
  const slot = selectedSlot();
  const running = pages[currentPage][slot] > 0;
  const label = 'PB ' + String(slot + 1).padStart(2, '0');
  const legend = slotSettings(slot).name;
  element('commandPrompt').textContent = workspace === 'midi' ? 'MIDI 接続と送受信ログ' :
    label + (legend ? '  ' + legend : '') + (workspace === 'program' ? ' · Shape' : ' · ' + percent(pages[currentPage][slot]));

  const actions = {
    liveDeck: [
      [running ? 'Stop' : 'Go', () => setLevel(slot, running ? 0 : 127)],
      ['名前を編集', () => element('cueName').scrollIntoView({block: 'nearest'})],
      ['Shapeを編集', () => openWorkspace('program')],
      ['前のページを選択', () => choosePage(-1), element('previous').disabled],
      ['次のページを選択', () => choosePage(1), element('next').disabled],
      ['Go Page', () => element('goPage').click()],
      ['MIDI Setup', () => openWorkspace('midi')],
    ],
    program: [
      [element('shapePlay').textContent, () => element('shapePlay').click()],
      ['フレームを追加', () => element('addFrame').click(), element('addFrame').disabled],
      ['BPMを編集', () => element('bpm').scrollIntoView({block: 'nearest'})],
      ['Rateを割り当て', () => { openWorkspace('liveDeck'); cueRate.focus(); }],
      ['前のページを選択', () => choosePage(-1), element('previous').disabled],
      ['Go Page', () => element('goPage').click()],
      ['Playbacksに戻る', () => openWorkspace('liveDeck')],
    ],
    midi: [
      ['MIDI機器を検出', () => element('connect').click()],
      ['入力を選択', () => element('midiIn').focus()],
      ['出力を選択', () => element('midiOut').focus()],
      ['チャンネルを選択', () => element('channel').focus()],
      ['MIDIログを消去', () => element('clear').click()],
      ['Go Page', () => element('goPage').click()],
      ['Playbacksに戻る', () => openWorkspace('liveDeck')],
    ],
  }[workspace];

  Array.from(element('softkeys').children).forEach((button, index) => {
    const [title, action, disabled = false] = actions[index];
    button.querySelector('span').textContent = title;
    button.onclick = action;
    button.disabled = disabled;
  });
}
on('clear', 'click', () => { logLines.length = 0; element('log').textContent = ''; });

for (let index = 0; index < settings.rates.length; index++) {
  const label = document.createElement('label');
  label.htmlFor = 'rate-' + index;
  label.textContent = 'Rate ' + (index + 1);
  const slider = document.createElement('input');
  slider.type = 'range';
  slider.id = label.htmlFor;
  slider.max = 200;
  slider.value = settings.rates[index];
  const display = document.createElement('output');
  display.value = slider.value + '%';
  const tile = document.createElement('div');
  tile.className = 'rate-tile';
  slider.addEventListener('input', () => {
    settings.rates[index] = Number(slider.value);
    display.value = slider.value + '%';
  });
  slider.addEventListener('change', save);
  tile.append(label, display, slider);
  element('rates').append(tile);
}

const shape = () => slotSettings(Number(element('shapeSlot').value));
let phase = 0;
let running = false;
let lastFrame = null;
function showShape() {
  phase = 0;
  lastFrame = null;
  element('bpm').value = shape().bpm;
  showFrames();
}
function showFrames() {
  const config = shape();
  const container = element('frames');
  container.replaceChildren();
  config.frames.forEach((value, index) => {
    const row = document.createElement('div');
    row.className = 'frame';
    const label = document.createElement('label');
    label.textContent = 'Frame ' + (index + 1);
    label.htmlFor = 'frame-' + index;
    const slider = document.createElement('input');
    slider.type = 'range';
    slider.id = label.htmlFor;
    slider.value = value;
    const display = document.createElement('output');
    display.value = value + '%';
    const remove = document.createElement('button');
    remove.textContent = '削除';
    remove.setAttribute('aria-label', label.textContent + 'を削除');
    remove.disabled = config.frames.length <= 2;
    slider.addEventListener('input', () => {
      config.frames[index] = Number(slider.value);
      display.value = slider.value + '%';
    });
    slider.addEventListener('change', save);
    remove.addEventListener('click', () => {
      config.frames.splice(index, 1);
      save();
      showFrames();
    });
    row.append(label, slider, display, remove);
    container.append(row);
  });
  element('addFrame').disabled = config.frames.length >= 8;
  updateSoftkeys();
}
on('shapeSlot', 'change', () => { showShape(); updateSelection(); });
on('bpm', 'change', () => {
  const input = element('bpm');
  shape().bpm = Math.max(1, Math.min(400, Math.round(input.valueAsNumber || 120)));
  input.value = shape().bpm;
  save();
});
on('addFrame', 'click', () => { shape().frames.push(50); save(); showFrames(); });
on('shapePlay', 'click', () => {
  running = !running;
  lastFrame = null;
  element('shapePlay').textContent = running ? '一時停止' : '再生';
  updateSoftkeys();
});
function animate(now) {
  const config = shape();
  const rate = config.rate === '' ? 100 : settings.rates[Number(config.rate)];
  const effectiveBpm = config.bpm * rate / 100;
  if (running && lastFrame !== null) {
    phase = (phase + Math.min(now - lastFrame, 100) * effectiveBpm / (60000 * config.frames.length)) % 1;
  }
  lastFrame = running ? now : null;
  const level = Math.round(shapeValue(config.frames, phase));
  const width = level + '%';
  if (element('shapeMeter').style.width !== width) element('shapeMeter').style.width = width;
  const summary = width + ' · ' + Number(effectiveBpm.toFixed(1)) + ' BPM';
  if (element('shapeReadout').value !== summary) element('shapeReadout').value = summary;
  requestAnimationFrame(animate);
}

showPage(0);
if (location.hash === '#workspace' || location.href === 'about:srcdoc') {
  showScreen(false, 'liveDeck');
  element('homeJump').hidden = true;
}
requestAnimationFrame(animate);
