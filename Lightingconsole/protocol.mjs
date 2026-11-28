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


// APC mini mk2 USB Port 0, MIDI channel 1. The ninth fader is the master.
export function readApcFader([status, control, level], bank = 0) {
  if (status !== 0xb0 || !Number.isInteger(control) || control < 0x30 || control > 0x37 ||
      !Number.isInteger(level) || level < 0 || level > 127 || (bank !== 0 && bank !== 8)) return null;
  const slot = bank + control - 0x30;
  return slot < 15 ? {slot, level} : null;
}
