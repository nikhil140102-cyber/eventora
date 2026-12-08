import crypto from 'node:crypto';
import { getCurrentUser } from '@/lib/auth.js';
import { can } from '@/lib/permissions.js';
import { db } from '@/lib/db.js';
import { audit } from '@/lib/audit.js';
import { isUuid } from '@/lib/format.js';
import { MAX_PHOTO_BYTES, MAX_VIDEO_BYTES, exifTaken, makeThumb, sniffMedia, storeBytes, zonedToDate } from '@/lib/media.js';

export const dynamic = 'force-dynamic';

const json = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

// One photo or video per request (the page sends them one after another so it can show progress).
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
  if (file.size > MAX_VIDEO_BYTES) return json({ error: `Too large. Videos can be up to ${MAX_VIDEO_BYTES / 1048576} MB and photos up to ${MAX_PHOTO_BYTES / 1048576} MB.` }, 413);

  const buf = Buffer.from(await file.arrayBuffer());
  const kind = sniffMedia(buf);
  if (kind?.heic) return json({ error: 'HEIC / HEIF photos are not supported. Use JPEG (on an iPhone: Settings > Camera > Formats > Most Compatible).' }, 415);
  if (!kind) return json({ error: 'Only photos (JPG, PNG, WebP, GIF) and videos (MP4, MOV, WebM) can be uploaded.' }, 415);
  if (kind.kind === 'photo' && buf.length > MAX_PHOTO_BYTES) return json({ error: `Photos can be up to ${MAX_PHOTO_BYTES / 1048576} MB.` }, 413);

  // When it was taken: the photo's own date if it has one, otherwise the file's date, otherwise now.
  const now = new Date();
  let takenAt = null; let source = 'upload';
  if (kind.mime === 'image/jpeg') {
    const t = zonedToDate(exifTaken(buf), event.timezone || undefined);
    if (t) { takenAt = t; source = 'photo'; }
  }
  const ms = Number(form.get('taken_ms'));
  if (!takenAt && Number.isFinite(ms) && ms > Date.UTC(2000, 0, 1)) { takenAt = new Date(ms); source = 'file'; }
  if (!takenAt || takenAt.getTime() > now.getTime() + 24 * 3600 * 1000) { takenAt = now; source = 'upload'; }

  const id = crypto.randomUUID();
  const { thumb, width, height } = kind.kind === 'photo' ? await makeThumb(buf) : { thumb: null, width: null, height: null };
  const { storage, data } = await storeBytes(id, buf);
  const name = String(file.name || `${kind.kind}.${kind.ext}`).replace(/[^\w.\- ]+/g, '_').slice(0, 120);
  await db.query(
    `insert into event_media (id, event_id, uploader_id, kind, file_name, mime, size_bytes, taken_at, taken_source, width, height, storage, data, thumb)
     values ($1,$2,$3,$4,$5,$6,$7,$8::timestamptz,$9,$10,$11,$12,$13,$14)`,
    [id, event.id, user.id, kind.kind, name, kind.mime, buf.length, takenAt.toISOString(), source, width, height, storage, data, thumb]
  );
  await audit(db, user.id, 'media.uploaded', 'event', event.id, { kind: kind.kind, name, bytes: buf.length });
  return json({ ok: true, id, kind: kind.kind, taken_at: takenAt.toISOString(), taken_source: source });
}
