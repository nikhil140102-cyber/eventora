import fs from 'node:fs/promises';
import path from 'node:path';
import { db } from './db.js';

// Photos and videos uploaded by the photographer. Not a 'use server' file: nothing here is callable from the browser.
// Vercel refuses any request body over 4.5 MB before the app even sees it, so a bigger file is sent in pieces of CHUNK_BYTES, one request each
// (see app/api/media/route.js). A photo is put together again when its last piece arrives; a video stays in its pieces (storage 'chunks') and is
// played back piece by piece, so even a big video never has to fit in one request or in memory.
// The limits below can be changed without code: MEDIA_MAX_PHOTO_MB and MEDIA_MAX_VIDEO_MB. On a free Neon database every uploaded byte counts
// against its 0.5 GB, so the hosted defaults stay moderate; object storage (Vercel Blob, S3...) is the way to go much bigger.
const ON_VERCEL = Boolean(process.env.VERCEL);
const MB = 1024 * 1024;
const envMb = (name, fallback) => { const n = Number(process.env[name]); return Number.isFinite(n) && n >= 1 ? n : fallback; };
export const MAX_PHOTO_BYTES = envMb('MEDIA_MAX_PHOTO_MB', ON_VERCEL ? 25 : 30) * MB;
export const MAX_VIDEO_BYTES = envMb('MEDIA_MAX_VIDEO_MB', ON_VERCEL ? 100 : 200) * MB;
// Pieces are this big (the last one is smaller). Kept well under Vercel's 4.5 MB request limit. Videos in pieces are read back with this size, so do not change it.
export const CHUNK_BYTES = 3 * MB;
export const ACCEPT = 'image/jpeg,image/png,image/webp,image/gif,video/mp4,video/quicktime,video/webm,.jpg,.jpeg,.png,.webp,.gif,.mp4,.mov,.m4v,.webm';
export const SORTS = {
  taken_desc: { col: 'taken_at', dir: 'desc', label: 'Date taken, newest first' },
  taken_asc: { col: 'taken_at', dir: 'asc', label: 'Date taken, oldest first' },
  uploaded_desc: { col: 'uploaded_at', dir: 'desc', label: 'Date uploaded, newest first' },
  uploaded_asc: { col: 'uploaded_at', dir: 'asc', label: 'Date uploaded, oldest first' },
};

const HEIC_BRANDS = new Set(['heic', 'heix', 'hevc', 'heim', 'heis', 'hevm', 'hevs', 'mif1', 'msf1', 'avif', 'avis']);

// What a file really is, judged by its first bytes and not by its name. Returns { kind, mime, ext }, { heic: true } or null.
export function sniffMedia(b) {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { kind: 'photo', mime: 'image/jpeg', ext: 'jpg' };
  if (b.length > 7 && b[0] === 0x89 && b.toString('latin1', 1, 4) === 'PNG') return { kind: 'photo', mime: 'image/png', ext: 'png' };
  if (b.length > 5 && b.toString('latin1', 0, 4) === 'GIF8') return { kind: 'photo', mime: 'image/gif', ext: 'gif' };
  if (b.length > 11 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return { kind: 'photo', mime: 'image/webp', ext: 'webp' };
  if (b.length > 3 && b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return { kind: 'video', mime: 'video/webm', ext: 'webm' };
  if (b.length > 11 && b.toString('latin1', 4, 8) === 'ftyp') {
    const brand = b.toString('latin1', 8, 12);
    if (HEIC_BRANDS.has(brand)) return { heic: true };
    return brand === 'qt  ' ? { kind: 'video', mime: 'video/quicktime', ext: 'mov' } : { kind: 'video', mime: 'video/mp4', ext: 'mp4' };
  }
  return null;
}

// The moment a JPEG says it was taken (EXIF DateTimeOriginal), as the camera wrote it: "2027-03-18 10:42:05" with no time zone. Null if there is none.
export function exifTaken(buf) {
  try {
    if (!(buf[0] === 0xff && buf[1] === 0xd8)) return null;
    let off = 2;
    while (off + 4 < buf.length && buf[off] === 0xff) {
      const marker = buf[off + 1]; const len = buf.readUInt16BE(off + 2);
      if (marker === 0xda) break;
      if (marker === 0xe1 && buf.toString('latin1', off + 4, off + 10) === 'Exif\0\0') return readTiff(buf, off + 10, Math.min(buf.length, off + 2 + len));
      off += 2 + len;
    }
  } catch { /* a damaged photo simply has no date */ }
  return null;
}
function readTiff(buf, base, end) {
  const le = buf.toString('latin1', base, base + 2) === 'II';
  const u16 = (o) => (le ? buf.readUInt16LE(o) : buf.readUInt16BE(o));
  const u32 = (o) => (le ? buf.readUInt32LE(o) : buf.readUInt32BE(o));
  if (u16(base + 2) !== 42) return null;
  const ifd = (p) => {
    const out = {}; const n = u16(p);
    for (let i = 0; i < n && i < 200; i++) {
      const e = p + 2 + i * 12; if (e + 12 > end) break;
      const tag = u16(e); const type = u16(e + 2); const count = u32(e + 4);
      if (type === 2) { const at = count > 4 ? base + u32(e + 8) : e + 8; out[tag] = buf.toString('latin1', at, at + Math.max(0, count - 1)); }
      else if (type === 4) out[tag] = u32(e + 8);
      else if (type === 3) out[tag] = u16(e + 8);
    }
    return out;
  };
  const main = ifd(base + u32(base + 4));
  const sub = typeof main[0x8769] === 'number' ? ifd(base + main[0x8769]) : {};
  const s = String(sub[0x9003] || sub[0x9004] || main[0x0132] || '');
  const m = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/.exec(s);
  return m && Number(m[1]) >= 1990 && Number(m[2]) >= 1 && Number(m[2]) <= 12 ? `${m[1]}-${m[2]}-${m[3]} ${m[4]}:${m[5]}:${m[6]}` : null;
}

function offsetMs(ms, tz) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(ms / 1000) * 1000;
}
// "2027-03-18 10:42:05" read as a wall-clock time in a time zone -> the real moment (a Date), or null.
export function zonedToDate(naive, tz = 'Asia/Kolkata') {
  const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(naive || '');
  if (!m) return null;
  const guess = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
  try {
    const t = guess - offsetMs(guess - offsetMs(guess, tz), tz);
    return Number.isNaN(t) ? null : new Date(t);
  } catch { return null; }
}

// Where the file's bytes go: a file under ./data/media on localhost, the database itself when a hosted database is configured.
const useDisk = () => !process.env.DATABASE_URL;
const mediaDir = () => path.resolve(/*turbopackIgnore: true*/ process.env.MEDIA_DIR || './data/media');
export const mediaPath = (id) => path.join(/*turbopackIgnore: true*/ mediaDir(), String(id));
export async function storeBytes(id, buf) {
  if (!useDisk()) return { storage: 'db', data: buf };
  await fs.mkdir(mediaDir(), { recursive: true });
  await fs.writeFile(mediaPath(id), buf);
  return { storage: 'disk', data: null };
}
export async function removeBytes(row) {
  if (row.storage === 'disk') await fs.rm(mediaPath(row.id), { force: true });
  if (row.storage === 'chunks') await db.query('delete from media_chunks where media_id = $1', [row.id]);
}

// Pieces of an upload that never finished (or whose event was deleted) are of no use after a day.
export async function purgeStaleChunks() {
  await db.query(`delete from media_chunks where created_at < now() - interval '1 day' and media_id not in (select id from event_media)`);
}

// Localhost: write a finished upload's pieces to ./data/media/<id> in order, one piece at a time.
export async function assembleToDisk(id, uploadId) {
  await fs.mkdir(mediaDir(), { recursive: true });
  const fh = await fs.open(mediaPath(id), 'w');
  try {
    const { n } = await db.one('select count(*)::int as n from media_chunks where media_id = $1', [uploadId]);
    for (let i = 0; i < n; i++) {
      const row = await db.one('select data from media_chunks where media_id = $1 and idx = $2', [uploadId, i]);
      await fh.write(Buffer.from(row.data));
    }
  } finally { await fh.close(); }
}
export const storesOnDisk = useDisk;

// A small preview of a photo (and its size). Falls back to no preview when the image library is not available.
export async function makeThumb(buf) {
  try {
    const sharp = (await import('sharp')).default;
    const img = sharp(buf, { failOn: 'none' });
    const meta = await img.metadata();
    const thumb = await img.rotate().resize(480, 480, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 72 }).toBuffer();
    const swap = meta.orientation && meta.orientation >= 5;
    return { thumb, width: swap ? meta.height : meta.width, height: swap ? meta.width : meta.height };
  } catch {
    return { thumb: null, width: null, height: null };
  }
}

export async function mediaMeta(id) {
  return db.one('select id, event_id, uploader_id, kind, file_name, mime, size_bytes, taken_at, storage, chunk_bytes, (thumb is not null) as has_thumb from event_media where id = $1', [id]);
}
