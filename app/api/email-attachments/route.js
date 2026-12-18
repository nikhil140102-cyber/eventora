import crypto from 'node:crypto';
import { getCurrentUser } from '@/lib/auth.js';
import { can } from '@/lib/permissions.js';
import { db } from '@/lib/db.js';
import { audit } from '@/lib/audit.js';
import { isUuid } from '@/lib/format.js';
import { ATTACH_MAX_FILE, ATTACH_ACCEPT, attachmentMime, cleanFileName, purgeAttachments } from '@/lib/attachments.js';
import { CHUNK_BYTES, purgeStaleChunks } from '@/lib/media.js';

export const dynamic = 'force-dynamic';

const json = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const MB = 1048576;
const badType = () => `That kind of file cannot be attached. Use ${ATTACH_ACCEPT.replaceAll('.', '').replaceAll(',', ', ').toUpperCase()}.`;
const tooBig = () => `Each file can be up to ${ATTACH_MAX_FILE / MB} MB.`;

async function store({ user, event, name, mime, buf }) {
  const id = crypto.randomUUID();
  await db.query(
    `insert into email_attachments (id, event_id, uploaded_by, file_name, mime, size_bytes, data) values ($1,$2,$3,$4,$5,$6,$7)`,
    [id, event.id, user.id, name, mime, buf.length, buf]
  );
  await audit(db, user.id, 'email.file_attached', 'event', event.id, { name, bytes: buf.length });
  return json({ ok: true, id, name, size: buf.length });
}

// A file to attach to an email, uploaded from the Email tab before the message is sent. Fields: event_id, file, and for a file bigger than one piece
// (3 MB, so a request stays under Vercel's limit): upload_id, chunk_index, chunk_total, file_size, file_name. Answers { ok, id, name, size } when the file is complete.
export async function POST(req) {
  const user = await getCurrentUser();
  if (!user || user.must_change_password) return json({ error: 'Please log in again.' }, 401);
  let form;
  try { form = await req.formData(); } catch { return json({ error: 'That upload could not be read. Try a smaller file.' }, 400); }
  const eventId = String(form.get('event_id') || '');
  const event = isUuid(eventId) ? await db.one('select id from events where id = $1 and deleted_at is null', [eventId]) : null;
  if (!event || !(await can(user.id, 'email.send', event.id))) return json({ error: 'You are not allowed to send emails for this event.' }, 403);
  const file = form.get('file');
  if (!file || typeof file === 'string' || !file.size) return json({ error: 'Please choose a file.' }, 400);
  const name = cleanFileName(form.get('file_name') || file.name);
  const mime = attachmentMime(name);
  if (!mime) return json({ error: badType() }, 415);

  const uploadId = String(form.get('upload_id') || '');
  if (!uploadId) {
    if (file.size > ATTACH_MAX_FILE) return json({ error: tooBig() }, 413);
    purgeAttachments().catch(() => {});
    return store({ user, event, name, mime, buf: Buffer.from(await file.arrayBuffer()) });
  }

  const index = Number(form.get('chunk_index')); const total = Number(form.get('chunk_total')); const size = Number(form.get('file_size'));
  if (!isUuid(uploadId) || ![index, total, size].every(Number.isInteger)) return json({ error: 'That upload could not be read. Try again.' }, 400);
  if (size > ATTACH_MAX_FILE) return json({ error: tooBig() }, 413);
  if (total < 2 || index < 0 || index >= total || size <= (total - 1) * CHUNK_BYTES || size > total * CHUNK_BYTES) return json({ error: 'That upload does not add up. Try again.' }, 400);
  if (file.size !== (index < total - 1 ? CHUNK_BYTES : size - (total - 1) * CHUNK_BYTES)) return json({ error: 'A piece of the file had the wrong size. Try again.' }, 400);
  const owner = await db.one('select user_id, event_id from media_chunks where media_id = $1 limit 1', [uploadId]);
  if (owner && (owner.user_id !== user.id || owner.event_id !== event.id)) return json({ error: 'That upload could not be read. Try again.' }, 409);
  if (index === 0) { purgeStaleChunks().catch(() => {}); purgeAttachments().catch(() => {}); }
  await db.query(
    `insert into media_chunks (media_id, idx, user_id, event_id, data) values ($1,$2,$3,$4,$5)
     on conflict (media_id, idx) do update set data = excluded.data, created_at = now()`,
    [uploadId, index, user.id, event.id, Buffer.from(await file.arrayBuffer())]
  );
  const { n } = await db.one('select count(*)::int as n from media_chunks where media_id = $1', [uploadId]);
  if (n < total) return json({ ok: true, received: n, of: total });
  const rows = await db.rows('select data from media_chunks where media_id = $1 order by idx', [uploadId]);
  await db.query('delete from media_chunks where media_id = $1', [uploadId]);
  const buf = Buffer.concat(rows.map((r) => Buffer.from(r.data)));
  if (buf.length !== size) return json({ error: 'Some of the file did not arrive. Please attach it again.' }, 400);
  return store({ user, event, name, mime, buf });
}
