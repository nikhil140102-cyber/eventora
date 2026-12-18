import crypto from 'node:crypto';
import { getCurrentUser } from '@/lib/auth.js';
import { can } from '@/lib/permissions.js';
import { db } from '@/lib/db.js';
import { audit } from '@/lib/audit.js';
import { isUuid } from '@/lib/format.js';
import { CHUNK_BYTES, MAX_PHOTO_BYTES, MAX_VIDEO_BYTES, assembleToDisk, exifTaken, makeThumb, purgeStaleChunks, sniffMedia, storeBytes, storesOnDisk, zonedToDate } from '@/lib/media.js';

export const dynamic = 'force-dynamic';

const json = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const mb = (n) => n / 1048576;
const tooLarge = () => `Too large. Videos can be up to ${mb(MAX_VIDEO_BYTES)} MB and photos up to ${mb(MAX_PHOTO_BYTES)} MB.`;
const HEIC = 'HEIC / HEIF photos are not supported. Use JPEG (on an iPhone: Settings > Camera > Formats > Most Compatible).';
const NOT_MEDIA = 'Only photos (JPG, PNG, WebP, GIF) and videos (MP4, MOV, WebM) can be uploaded.';

// When it was taken: the photo's own date if it has one, otherwise the file's date, otherwise now.
function takenFor(kind, buf, takenMs, tz) {
  const now = new Date();
  let takenAt = null; let source = 'upload';
  if (buf && kind.mime === 'image/jpeg') {
    const t = zonedToDate(exifTaken(buf), tz || undefined);
    if (t) { takenAt = t; source = 'photo'; }
  }
  const ms = Number(takenMs);
  if (!takenAt && Number.isFinite(ms) && ms > Date.UTC(2000, 0, 1)) { takenAt = new Date(ms); source = 'file'; }
  if (!takenAt || takenAt.getTime() > now.getTime() + 24 * 3600 * 1000) { takenAt = now; source = 'upload'; }
  return { takenAt, source };
}
const cleanName = (name, kind) => String(name || `${kind.kind}.${kind.ext}`).replace(/[^\w.\- ]+/g, '_').slice(0, 120);

async function saveRow(m, user) {
  await db.query(
    `insert into event_media (id, event_id, uploader_id, kind, file_name, mime, size_bytes, taken_at, taken_source, width, height, storage, data, thumb, chunk_bytes)
     values ($1,$2,$3,$4,$5,$6,$7,$8::timestamptz,$9,$10,$11,$12,$13,$14,$15)`,
    [m.id, m.eventId, user.id, m.kind.kind, m.name, m.kind.mime, m.size, m.takenAt.toISOString(), m.source, m.width ?? null, m.height ?? null, m.storage, m.data ?? null, m.thumb ?? null, m.chunkBytes ?? null]
  );
  await audit(db, user.id, 'media.uploaded', 'event', m.eventId, { kind: m.kind.kind, name: m.name, bytes: m.size });
  return json({ ok: true, id: m.id, kind: m.kind.kind, taken_at: m.takenAt.toISOString(), taken_source: m.source });
}

// A file that fits in one request.
async function wholeFile({ file, event, user, form }) {
  if (file.size > MAX_VIDEO_BYTES) return json({ error: tooLarge() }, 413);
  const buf = Buffer.from(await file.arrayBuffer());
  const kind = sniffMedia(buf);
  if (kind?.heic) return json({ error: HEIC }, 415);
  if (!kind) return json({ error: NOT_MEDIA }, 415);
  if (kind.kind === 'photo' && buf.length > MAX_PHOTO_BYTES) return json({ error: `Photos can be up to ${mb(MAX_PHOTO_BYTES)} MB.` }, 413);
  const { takenAt, source } = takenFor(kind, buf, form.get('taken_ms'), event.timezone);
  const id = crypto.randomUUID();
  const { thumb, width, height } = kind.kind === 'photo' ? await makeThumb(buf) : { thumb: null, width: null, height: null };
  const { storage, data } = await storeBytes(id, buf);
  return saveRow({ id, eventId: event.id, kind, name: cleanName(file.name, kind), size: buf.length, takenAt, source, width, height, storage, data, thumb }, user);
}

// One piece of a bigger file. Fields: upload_id (a new id made by the page, which becomes the file's id), chunk_index, chunk_total, file_size, file_name.
// The pieces are kept until the last one arrives; then a photo is put together (it needs its date and preview) and a video stays in its pieces.
async function onePiece({ file, event, user, form }) {
  const uploadId = String(form.get('upload_id') || '');
  const index = Number(form.get('chunk_index')); const total = Number(form.get('chunk_total')); const size = Number(form.get('file_size'));
  if (!isUuid(uploadId) || ![index, total, size].every(Number.isInteger)) return json({ error: 'That upload could not be read. Try again.' }, 400);
  if (size > MAX_VIDEO_BYTES) return json({ error: tooLarge() }, 413);
  if (total < 2 || index < 0 || index >= total || size <= (total - 1) * CHUNK_BYTES || size > total * CHUNK_BYTES) return json({ error: 'That upload does not add up. Try again.' }, 400);
  if (file.size !== (index < total - 1 ? CHUNK_BYTES : size - (total - 1) * CHUNK_BYTES)) return json({ error: 'A piece of the file had the wrong size. Try again.' }, 400);

  // The last piece sent again after the file was finished (the answer was lost on the way): tell the page it worked.
  const finished = await db.one('select id, uploader_id, kind, taken_at, taken_source from event_media where id = $1', [uploadId]);
  if (finished) return finished.uploader_id === user.id ? json({ ok: true, id: finished.id, kind: finished.kind, taken_at: finished.taken_at, taken_source: finished.taken_source }) : json({ error: 'That upload could not be read. Try again.' }, 409);
  const owner = await db.one('select user_id, event_id from media_chunks where media_id = $1 limit 1', [uploadId]);
  if (owner && (owner.user_id !== user.id || owner.event_id !== event.id)) return json({ error: 'That upload could not be read. Try again.' }, 409);

  const buf = Buffer.from(await file.arrayBuffer());
  if (index === 0) {
    // Refuse a wrong kind of file now, not after the whole file has travelled.
    const kind = sniffMedia(buf);
    if (kind?.heic) return json({ error: HEIC }, 415);
    if (!kind) return json({ error: NOT_MEDIA }, 415);
    if (kind.kind === 'photo' && size > MAX_PHOTO_BYTES) return json({ error: `Photos can be up to ${mb(MAX_PHOTO_BYTES)} MB.` }, 413);
    purgeStaleChunks().catch(() => {});
  }
  await db.query(
    `insert into media_chunks (media_id, idx, user_id, event_id, data) values ($1,$2,$3,$4,$5)
     on conflict (media_id, idx) do update set data = excluded.data, created_at = now()`,
    [uploadId, index, user.id, event.id, buf]
  );
  const { n } = await db.one('select count(*)::int as n from media_chunks where media_id = $1', [uploadId]);
  if (n < total) return json({ ok: true, received: n, of: total });

  // Every piece is here.
  const dropPieces = () => db.query('delete from media_chunks where media_id = $1', [uploadId]);
  const head = await db.one('select substring(data from 1 for 64) as head from media_chunks where media_id = $1 and idx = 0', [uploadId]);
  const kind = head ? sniffMedia(Buffer.from(head.head)) : null;
  if (!kind || kind.heic) { await dropPieces(); return json({ error: kind?.heic ? HEIC : NOT_MEDIA }, 415); }
  const sum = await db.one('select coalesce(sum(length(data)), 0)::bigint as s, count(distinct idx)::int as c from media_chunks where media_id = $1', [uploadId]);
  if (Number(sum.s) !== size || sum.c !== total) { await dropPieces(); return json({ error: 'Some of the file did not arrive. Please upload it again.' }, 400); }
  const name = cleanName(form.get('file_name'), kind);

  if (kind.kind === 'photo') {
    if (size > MAX_PHOTO_BYTES) { await dropPieces(); return json({ error: `Photos can be up to ${mb(MAX_PHOTO_BYTES)} MB.` }, 413); }
    const whole = Buffer.concat((await db.rows('select data from media_chunks where media_id = $1 order by idx', [uploadId])).map((r) => Buffer.from(r.data)));
    const { takenAt, source } = takenFor(kind, whole, form.get('taken_ms'), event.timezone);
    const { thumb, width, height } = await makeThumb(whole);
    const { storage, data } = await storeBytes(uploadId, whole);
    const res = await saveRow({ id: uploadId, eventId: event.id, kind, name, size: whole.length, takenAt, source, width, height, storage, data, thumb }, user);
    await dropPieces();
    return res;
  }

  const { takenAt, source } = takenFor(kind, null, form.get('taken_ms'), event.timezone);
  if (storesOnDisk()) {
    await assembleToDisk(uploadId, uploadId);
    const res = await saveRow({ id: uploadId, eventId: event.id, kind, name, size, takenAt, source, storage: 'disk' }, user);
    await dropPieces();
    return res;
  }
  // Hosted: the video stays in its pieces.
  return saveRow({ id: uploadId, eventId: event.id, kind, name, size, takenAt, source, storage: 'chunks', chunkBytes: CHUNK_BYTES }, user);
}

// One photo or video per request (the page sends them one after another so it can show progress); a big file arrives as several requests (see onePiece).
// Fields: event_id, file, taken_ms (the file's own last-changed time in milliseconds, which phones and cameras set to when it was taken).
export async function POST(req) {
  const user = await getCurrentUser();
  if (!user || user.must_change_password) return json({ error: 'Please log in again.' }, 401);
  let form;
  try { form = await req.formData(); } catch { return json({ error: 'That upload could not be read. Try a smaller file.' }, 400); }
  const eventId = String(form.get('event_id') || '');
  if (!eventId) return json({ error: 'Choose the event these files belong to.' }, 400);
  const event = isUuid(eventId) ? await db.one('select id, timezone from events where id = $1', [eventId]) : null;
  if (!event || !(await can(user.id, 'photo.upload', event.id))) return json({ error: 'You are not allowed to upload to this event.' }, 403);
  if (!(await db.one(`select 1 as x from event_features where event_id = $1 and feature_key = 'media' and enabled`, [event.id]))) return json({ error: 'The Pictures and videos module is switched off for this event. Switch it on in the event\'s Setup first.' }, 403);
  const file = form.get('file');
  if (!file || typeof file === 'string' || !file.size) return json({ error: 'Please choose a file.' }, 400);
  return form.get('upload_id') ? onePiece({ file, event, user, form }) : wholeFile({ file, event, user, form });
}
