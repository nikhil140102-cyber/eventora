import path from 'node:path';
import { db } from './db.js';
import { unseal } from './docstore.js';

// The "desk view" of an ID document: what the registration desk is allowed to see after a QR scan.
// It is the whole card BLURRED beyond reading, with only the face (and, if someone marked it, the printed name) left sharp, plus the plain crops of those two.
// Everything else on the document (numbers, address, dates, barcodes) is destroyed on the server, from the stored original, on every request:
// the card is cut down to a few dozen pixels across before it is shown again, so no sharpening or zooming can bring the details back.
// The boxes are kept as fractions of the picture (0 to 1, after the phone's rotation is applied), so they do not depend on the file's size.
// Not a 'use server' file: nothing here is callable from the browser.

export const FACE_MAX_AREA = 0.35; // a face box may cover at most this much of the picture (so "the whole card" cannot be marked as a face)
export const NAME_MAX_AREA = 0.12; // a name strip may cover at most this much
const MIN_SIDE = 0.02;

// A box from the browser or the detector, made safe: numbers, inside the picture, not tiny, not too big. Returns null when it cannot be used.
export function cleanBox(b, maxArea) {
  if (!b || typeof b !== 'object') return null;
  let { x, y, w, h } = b;
  [x, y, w, h] = [x, y, w, h].map((n) => Number(n));
  if (![x, y, w, h].every(Number.isFinite)) return null;
  x = Math.max(0, Math.min(1, x)); y = Math.max(0, Math.min(1, y));
  w = Math.min(w, 1 - x); h = Math.min(h, 1 - y);
  if (w < MIN_SIDE || h < MIN_SIDE || w * h > maxArea) return null;
  const r = (n) => Math.round(n * 10000) / 10000;
  return { x: r(x), y: r(y), w: r(w), h: r(h) };
}
export const cleanFace = (b) => cleanBox(b, FACE_MAX_AREA);
export const cleanName = (b) => cleanBox(b, NAME_MAX_AREA);

export const isImageMime = (mime) => mime === 'image/jpeg' || mime === 'image/png';

// Is there a face on file for this document, so the desk can be shown something?
export const hasDeskFace = (d) => isImageMime(d.mime) && !!cleanFace(d.desk_face);

async function sharpOf() { return (await import('sharp')).default; }

// The picture as it is meant to be seen (phone rotation applied) and its size.
async function oriented(buf) {
  const sharp = await sharpOf();
  const { data, info } = await sharp(buf, { failOn: 'none' }).rotate().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

// Cut one part out of a document: 'face' or 'name'. Returns a JPEG without any metadata, or null when there is nothing to show.
export async function renderPart(buf, doc, part) {
  const box = part === 'name' ? cleanName(doc.desk_name) : cleanFace(doc.desk_face);
  if (!box || !isImageMime(doc.mime)) return null;
  const sharp = await sharpOf();
  const o = await oriented(buf);
  const left = Math.max(0, Math.min(o.width - 1, Math.round(box.x * o.width)));
  const top = Math.max(0, Math.min(o.height - 1, Math.round(box.y * o.height)));
  const width = Math.max(1, Math.min(o.width - left, Math.round(box.w * o.width)));
  const height = Math.max(1, Math.min(o.height - top, Math.round(box.h * o.height)));
  const fit = part === 'name' ? { width: 760, height: 160 } : { width: 520, height: 600 };
  return sharp(o.data, { failOn: 'none' })
    .extract({ left, top, width, height })
    .resize({ ...fit, fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 82 })
    .toBuffer();
}

const CARD_WIDTH = 900; // the card is shown at most this wide
const BLUR_ACROSS = 40; // the whole card is first cut down to this many pixels across: a digit or a bar code is then far less than one pixel

// The whole card as the desk sees it: everything blurred beyond reading except the face box and (if marked) the printed-name box, which stay sharp.
// Returns a JPEG without any metadata, or null when there is no face on file or the file is not a picture.
export async function renderCard(buf, doc) {
  const face = cleanFace(doc.desk_face);
  if (!face || !isImageMime(doc.mime)) return null;
  const name = cleanName(doc.desk_name);
  const sharp = await sharpOf();
  const o = await oriented(buf);
  const W = Math.min(CARD_WIDTH, o.width);
  const H = Math.max(1, Math.round((o.height * W) / o.width));
  const tinyH = Math.max(6, Math.round((BLUR_ACROSS * o.height) / o.width));
  const tiny = await sharp(o.data, { failOn: 'none' }).resize({ width: BLUR_ACROSS, height: tinyH, fit: 'fill', kernel: 'cubic' }).png().toBuffer();
  const base = await sharp(tiny).resize({ width: W, height: H, fit: 'fill', kernel: 'cubic' }).blur(5).png().toBuffer();
  const px = (b) => {
    const left = Math.max(0, Math.min(W - 1, Math.round(b.x * W)));
    const top = Math.max(0, Math.min(H - 1, Math.round(b.y * H)));
    return { left, top, width: Math.max(1, Math.min(W - left, Math.round(b.w * W))), height: Math.max(1, Math.min(H - top, Math.round(b.h * H))) };
  };
  const clear = [face, name].filter(Boolean).map(px);
  const full = await sharp(o.data, { failOn: 'none' }).resize({ width: W, height: H, fit: 'fill' }).png().toBuffer();
  const layers = [];
  for (const c of clear) layers.push({ input: await sharp(full).extract(c).png().toBuffer(), left: c.left, top: c.top });
  // A thin frame round the clear parts, so it is plain what the desk may rely on.
  try {
    const rects = clear.map((c) => `<rect x="${c.left + 1}" y="${c.top + 1}" width="${Math.max(1, c.width - 2)}" height="${Math.max(1, c.height - 2)}" fill="none" stroke="#ffffff" stroke-width="4"/><rect x="${c.left + 1}" y="${c.top + 1}" width="${Math.max(1, c.width - 2)}" height="${Math.max(1, c.height - 2)}" fill="none" stroke="#5b4bdb" stroke-width="2"/>`).join('');
    layers.push({ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">${rects}</svg>`), left: 0, top: 0 });
  } catch { /* no frame, the card is still correct */ }
  return sharp(base).composite(layers).jpeg({ quality: 82 }).toBuffer();
}

/* ---------- Finding the face by itself ---------- */

// The detector (a small neural network, about 190 KB) runs inside this server with WebAssembly: nothing is sent to any other company.
// It is loaded the first time it is needed. If it cannot start (for example a server that blocks WebAssembly), finding a face simply returns null
// and the team marks the face by hand.
let engine = null;
const modelDir = () => path.join(process.cwd(), 'lib', 'models');
const wasmDir = () => path.join(process.cwd(), 'node_modules', '@tensorflow', 'tfjs-backend-wasm', 'dist') + path.sep;
const unwrap = (m) => (m && m.default && typeof m.default === 'object' && Object.keys(m.default).length >= Object.keys(m).length ? m.default : m);

async function loadEngine() {
  if (!engine) {
    engine = (async () => {
      try {
        const tf = unwrap(await import('@tensorflow/tfjs'));
        const wasm = unwrap(await import('@tensorflow/tfjs-backend-wasm'));
        const faceapi = unwrap(await import('@vladmandic/face-api/dist/face-api.node-wasm.js'));
        wasm.setWasmPaths(wasmDir());
        await tf.setBackend('wasm');
        await tf.ready();
        await faceapi.nets.tinyFaceDetector.loadFromDisk(modelDir());
        return { tf, faceapi };
      } catch (e) {
        console.error('[eventora] face finder unavailable:', e?.message || e);
        return null;
      }
    })();
  }
  return engine;
}

async function rgb(buf, maxSide) {
  const sharp = await sharpOf();
  const { data, info } = await sharp(buf, { failOn: 'none' }).rotate().removeAlpha()
    .resize({ width: maxSide, height: maxSide, fit: 'inside', withoutEnlargement: true }).raw().toBuffer({ resolveWithObject: true });
  return { data, w: info.width, h: info.height };
}

async function detect(eng, data, w, h, size, threshold) {
  const t = eng.tf.tensor3d(new Uint8Array(data.buffer, data.byteOffset, data.length), [h, w, 3], 'int32');
  try {
    const found = await eng.faceapi.detectAllFaces(t, new eng.faceapi.TinyFaceDetectorOptions({ inputSize: size, scoreThreshold: threshold }));
    return found.map((f) => ({ x: f.box.x, y: f.box.y, w: f.box.width, h: f.box.height, s: f.score }));
  } finally {
    t.dispose();
  }
}

// One pass over the whole picture; if nothing is found (a small face on a big scan), a second pass over overlapping tiles.
async function allFaces(eng, buf) {
  const first = await rgb(buf, 1600);
  let faces = (await detect(eng, first.data, first.w, first.h, 608, 0.4)).map((f) => ({ ...f, W: first.w, H: first.h }));
  if (faces.length) return faces;
  const big = await rgb(buf, 2400);
  const tile = 640;
  const stride = 400;
  for (let y = 0; ; y += stride) {
    const y0 = Math.max(0, Math.min(y, big.h - tile));
    for (let x = 0; ; x += stride) {
      const x0 = Math.max(0, Math.min(x, big.w - tile));
      const tw = Math.min(tile, big.w); const th = Math.min(tile, big.h);
      const part = Buffer.alloc(tw * th * 3);
      for (let r = 0; r < th; r++) big.data.copy(part, r * tw * 3, ((y0 + r) * big.w + x0) * 3, ((y0 + r) * big.w + x0 + tw) * 3);
      for (const f of await detect(eng, part, tw, th, 608, 0.4)) faces.push({ ...f, x: f.x + x0, y: f.y + y0, W: big.w, H: big.h });
      if (x0 + tw >= big.w) break;
    }
    if (y0 + Math.min(tile, big.h) >= big.h) break;
  }
  return faces;
}

// The box to show the desk for the best face: the main picture rather than a small "ghost" copy, with room for hair and shoulders.
export async function findFace(buf) {
  const eng = await loadEngine();
  if (!eng) return null;
  const faces = await allFaces(eng, buf);
  if (!faces.length) return null;
  faces.sort((a, b) => b.s * Math.sqrt(b.w * b.h) - a.s * Math.sqrt(a.w * a.h));
  const f = faces[0];
  const px = f.w * 0.18; const top = f.h * 0.3; const bottom = f.h * 0.12;
  const x = Math.max(0, f.x - px); const y = Math.max(0, f.y - top);
  const w = Math.min(f.W - x, f.w + 2 * px); const h = Math.min(f.H - y, f.h + top + bottom);
  return cleanFace({ x: x / f.W, y: y / f.H, w: w / f.W, h: h / f.H });
}

const withTimeout = (p, ms) => Promise.race([p, new Promise((resolve) => setTimeout(() => resolve(undefined), ms))]);

// Looks for the face of one document and saves the result. Never throws, never replaces a box a person marked, and records that it tried
// (so a document with no usable face is not searched again and again; the team can ask for a new search or mark the face by hand).
export async function autoFindFace(docId, ms = 20000) {
  try {
    const d = await db.one('select id, mime, blob, desk_source from guest_documents where id = $1', [docId]);
    if (!d || d.desk_source === 'manual') return null;
    let box = null;
    if (isImageMime(d.mime)) {
      const found = await withTimeout(findFace(unseal(d.blob)), ms);
      if (found === undefined) return null; // ran out of time: say nothing is recorded, so the next look tries again
      box = found || null;
    }
    await db.query(
      `update guest_documents set desk_face = $2::jsonb, desk_source = case when $2::jsonb is null then null::text else 'auto' end, desk_checked_at = now()
        where id = $1 and (desk_source is null or desk_source = 'auto')`,
      [d.id, box ? JSON.stringify(box) : null]
    );
    return box;
  } catch (e) {
    console.error('[eventora] face search failed:', e?.message || e);
    return null;
  }
}

// What the registration desk is shown for a guest: the documents of theirs that have a face on file (identity documents first).
// A document nobody has searched yet is searched now, so the first scan of a guest whose upload was never looked at still works.
export async function deskDocsFor(guest, photoOnly) {
  const rows = await db.rows(
    `select id, doc_type, kind, mime, desk_face, desk_name, desk_checked_at from guest_documents
      where event_id = $1 and status <> 'rejected' and (guest_id = $2 or ($3::uuid is not null and registration_id = $3::uuid))
      order by (doc_type = 'address_proof'), uploaded_at`,
    [guest.event_id, guest.id, guest.registration_id || null]
  );
  const out = [];
  for (const d of rows.filter(photoOnly)) {
    if (!d.desk_face && !d.desk_checked_at && isImageMime(d.mime)) {
      d.desk_face = await autoFindFace(d.id, 12000);
    }
    if (hasDeskFace(d)) out.push({ ...d, hasName: !!cleanName(d.desk_name) });
  }
  return out;
}
