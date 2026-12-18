// Files attached to emails sent from the Email tab. Not a 'use server' file: nothing here is callable from the browser.
// A file is uploaded first (app/api/email-attachments/route.js), kept once in email_attachments, and every email of the send points to it by id.
import { db } from '@/lib/db.js';
import { isUuid } from '@/lib/format.js';

const MB = 1024 * 1024;
export const ATTACH_MAX_FILES = 5;
export const ATTACH_MAX_FILE = 8 * MB;
export const ATTACH_MAX_TOTAL = 10 * MB;
// What may be attached: documents, pictures and calendar files. Programs and scripts are refused (mail services block them anyway).
export const ATTACH_TYPES = {
  pdf: 'application/pdf', doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  csv: 'text/csv', txt: 'text/plain', rtf: 'application/rtf', odt: 'application/vnd.oasis.opendocument.text', ods: 'application/vnd.oasis.opendocument.spreadsheet',
  odp: 'application/vnd.oasis.opendocument.presentation', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
  ics: 'text/calendar', zip: 'application/zip',
};
export const ATTACH_ACCEPT = Object.keys(ATTACH_TYPES).map((x) => `.${x}`).join(',');
export const attachmentMime = (name) => ATTACH_TYPES[String(name || '').split('.').pop().toLowerCase()] || null;
// The name as the person's computer gave it, without any folder part, without characters a mail program could trip on, and not starting with a dot.
export const cleanFileName = (name) => String(name || 'file').split(/[\\/]/).pop().replace(/[^\p{L}\p{N}_.\- ()]+/gu, '_').replace(/\s+/g, ' ').replace(/^[. _]+/, '').trim().slice(0, 120) || 'file';

// The ids sent by the Email tab form -> { files: [{ id, file_name, size_bytes }] } or { error }. Every file must belong to this event.
export async function checkAttachments(eventId, ids) {
  const list = [...new Set((ids || []).map(String).filter(Boolean))];
  if (!list.length) return { files: [] };
  if (list.length > ATTACH_MAX_FILES) return { error: `Attach at most ${ATTACH_MAX_FILES} files.` };
  if (!list.every(isUuid)) return { error: 'One of the attached files could not be found. Please attach it again.' };
  const rows = await db.rows('select id, file_name, size_bytes from email_attachments where id = any($1::uuid[]) and event_id = $2', [list, eventId]);
  if (rows.length !== list.length) return { error: 'One of the attached files could not be found. Please attach it again.' };
  if (rows.reduce((n, r) => n + Number(r.size_bytes), 0) > ATTACH_MAX_TOTAL) return { error: `The attached files are over ${ATTACH_MAX_TOTAL / MB} MB in all. Attach fewer or smaller files.` };
  return { files: list.map((id) => rows.find((r) => r.id === id)) };
}

// The bytes of attached files, for sending. A send to many people asks for the same files again and again, so they are kept for a short while.
const cache = (globalThis.__eventoraAttach ??= new Map());
const KEEP_MS = 3 * 60 * 1000;
export async function loadAttachments(ids) {
  const out = [];
  const now = Date.now();
  for (const [k, v] of cache) if (now - v.at > KEEP_MS) cache.delete(k);
  const need = [];
  for (const id of ids || []) {
    const hit = cache.get(String(id));
    if (hit) { hit.at = now; out.push(hit.file); } else need.push(String(id));
  }
  if (need.length) {
    const rows = await db.rows('select id, file_name, mime, data from email_attachments where id = any($1::uuid[])', [need]);
    for (const id of need) {
      const r = rows.find((x) => x.id === id);
      if (!r) throw new Error('An attached file is no longer available, so this email was not sent. Send it again with the file attached.');
      const file = { id, filename: r.file_name, contentType: r.mime, buf: Buffer.from(r.data) };
      cache.set(id, { at: now, file });
      out.push(file);
    }
  }
  // Keep the order the files were attached in.
  const order = (ids || []).map(String);
  return out.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
}

// Files that nothing needs any more (no waiting or scheduled email uses them, and they are over a week old).
export async function purgeAttachments() {
  await db.query(
    `delete from email_attachments a
      where a.created_at < now() - interval '8 days'
        and not exists (select 1 from email_jobs j where j.status in ('scheduled','running') and a.id = any(j.files))
        and not exists (select 1 from email_log l where l.status in ('queued','sending','failed') and l.created_at > now() - interval '8 days' and a.id = any(l.files))`
  );
}

export const sizeText = (n) => (n >= MB ? `${(n / MB).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
