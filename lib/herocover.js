// Checks a picture uploaded for the public page's hero. Only JPEG, PNG and WebP are accepted, judged by the file's first bytes and not its name,
// and the size is read from the file itself. Not a 'use server' file: nothing here is callable from the browser.

export const MAX_HERO_BYTES = 3 * 1024 * 1024;

function jpegSize(b) {
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) { i += 1; continue; }
    const m = b[i + 1];
    if (m === 0xff) { i += 1; continue; }
    if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return { height: b.readUInt16BE(i + 5), width: b.readUInt16BE(i + 7) };
    if (m === 0xd8 || (m >= 0xd0 && m <= 0xd7) || m === 0x01) { i += 2; continue; }
    i += 2 + b.readUInt16BE(i + 2);
  }
  return null;
}

function webpSize(b) {
  const tag = b.subarray(12, 16).toString('latin1');
  if (tag === 'VP8X' && b.length >= 30) return { width: 1 + b.readUIntLE(24, 3), height: 1 + b.readUIntLE(27, 3) };
  if (tag === 'VP8 ' && b.length >= 30) return { width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff };
  if (tag === 'VP8L' && b.length >= 25) {
    const v = b.readUInt32LE(21);
    return { width: (v & 0x3fff) + 1, height: ((v >> 14) & 0x3fff) + 1 };
  }
  return null;
}

// { mime, ext, width, height } or null when it is not a picture we accept.
export function inspectImage(buf) {
  const b = Buffer.from(buf);
  let info = null;
  if (b.length > 24 && b[0] === 0x89 && b.subarray(1, 4).toString('latin1') === 'PNG') info = { mime: 'image/png', ext: 'png', width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
  else if (b.length > 12 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) { const s = jpegSize(b); if (s) info = { mime: 'image/jpeg', ext: 'jpg', ...s }; }
  else if (b.length > 30 && b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP') { const s = webpSize(b); if (s) info = { mime: 'image/webp', ext: 'webp', ...s }; }
  if (!info || !info.width || !info.height) return null;
  return info;
}
