// CODE Mini 1000T Pro manual §8.2.3. Page and playback indices are zero-based.
export const playbackPage = (channel, page) => [0xb0 | channel, page, 0];
export const playbackLevel = (channel, slot, level) => [0x90 | channel, slot, level];

export function readPlayback(channel, [status, index, value]) {
  if (status === (0xb0 | channel) && index >= 0 && index < 40 && value === 0) {
    return { page: index };
  }
  if (status === (0x90 | channel) && index >= 0 && index < 15 && value >= 0 && value <= 127) {
    return { slot: index, level: value };
  }
  return null;
}

export function shapeValue(frames, phase) {
  const position = phase * frames.length;
  const index = Math.floor(position);
  const start = frames[index];
  return start + (frames[(index + 1) % frames.length] - start) * (position - index);
}


// APC mini mk2 USB Port 0, MIDI channel 1. Physical faders use CC 48–56.
export function readApcPhysicalFader(bytes) {
  if (bytes.length !== 3) return null;
  const [status, control, level] = bytes;
  if (status !== 0xb0 || !Number.isInteger(control) || control < 0x30 || control > 0x38 ||
      !Number.isInteger(level) || level < 0 || level > 127) return null;
  return {slot: control - 0x30, level};
}

// CODE playback banks use the eight channel faders and leave the master free.
export function readApcFader(bytes, bank = 0) {
  const fader = readApcPhysicalFader(bytes);
  if (!fader || fader.slot === 8 || (bank !== 0 && bank !== 8)) return null;
  const slot = bank + fader.slot;
  return slot < 15 ? {slot, level: fader.level} : null;
}

// APC Track buttons are notes 100–107 on channel 1, with eight physical keys.
export function readApcTrackKey(bytes) {
  if (bytes.length !== 3) return null;
  const [status, note, velocity] = bytes;
  if ((status !== 0x90 && status !== 0x80) || !Number.isInteger(note) || note < 0x64 || note > 0x6b ||
      !Number.isInteger(velocity) || velocity < 0 || velocity > 127) return null;
  return {slot: note - 0x64, pressed: status === 0x90 && velocity > 0};
}

// APC Scene Launch (right-hand Soft Keys) are notes 112–119 on channel 1.
export function readApcSoftKeyPress(bytes) {
  if (bytes.length !== 3) return null;
  const [status, note, velocity] = bytes;
  if (status !== 0x90 || !Number.isInteger(note) || note < 0x70 || note > 0x77 ||
      !Number.isInteger(velocity) || velocity < 1 || velocity > 127) return null;
  return note - 0x70;
}
