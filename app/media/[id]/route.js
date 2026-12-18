import fs from 'node:fs';
import { Readable } from 'node:stream';
import { getCurrentUser } from '@/lib/auth.js';
import { can } from '@/lib/permissions.js';
import { db } from '@/lib/db.js';
import { isUuid } from '@/lib/format.js';
import { mediaMeta, mediaPath } from '@/lib/media.js';

export const dynamic = 'force-dynamic';

// A photo or video. Only people who upload for the event, or edit it, can open it. Supports ranges so videos can be played and skipped through.
export async function GET(req, { params }) {
  const { id } = await params;
  const user = await getCurrentUser();
  if (!user || user.must_change_password) return new Response('Please log in.', { status: 401 });
  const m = isUuid(id) ? await mediaMeta(id) : null;
  if (!m) return new Response('Not found.', { status: 404 });
  if (!(await can(user.id, 'photo.upload', m.event_id)) && !(await can(user.id, 'event.edit', m.event_id))) return new Response('Not allowed.', { status: 403 });

  const q = new URL(req.url).searchParams;
  const safeName = m.file_name.replace(/"/g, '');
  const base = { 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, max-age=3600', 'Accept-Ranges': 'bytes' };
  if (q.get('thumb') && m.has_thumb) {
    const t = await db.one('select thumb from event_media where id = $1', [id]);
    return new Response(Buffer.from(t.thumb), { headers: { ...base, 'Content-Type': 'image/jpeg' } });
  }
  const size = Number(m.size_bytes);
  let start = 0; let end = size - 1; let status = 200;
  const r = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get('range') || '');
  if (r && (r[1] || r[2])) {
    if (r[1] === '') start = Math.max(0, size - Number(r[2]));
    else { start = Number(r[1]); if (r[2] !== '') end = Math.min(Number(r[2]), size - 1); }
    if (start > end || start >= size) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
    status = 206;
  }
  const headers = {
    ...base,
    'Content-Type': m.mime,
    'Content-Length': String(end - start + 1),
    'Content-Disposition': `${q.get('download') ? 'attachment' : 'inline'}; filename="${safeName}"`,
    ...(status === 206 ? { 'Content-Range': `bytes ${start}-${end}/${size}` } : {}),
  };
  if (m.storage === 'disk') {
    return new Response(Readable.toWeb(fs.createReadStream(mediaPath(id), { start, end })), { status, headers });
  }
  if (m.storage === 'chunks') {
    // A video kept in pieces of chunk_bytes each: read only the pieces this range touches, one at a time.
    const size1 = Number(m.chunk_bytes);
    const first = Math.floor(start / size1); const last = Math.floor(end / size1);
    let at = first;
    const body = new ReadableStream({
      async pull(controller) {
        if (at > last) { controller.close(); return; }
        const piece = await db.one('select data from media_chunks where media_id = $1 and idx = $2', [id, at]);
        if (!piece) { controller.error(new Error('A piece of this video is missing.')); return; }
        const buf = Buffer.from(piece.data);
        const from = at === first ? start - first * size1 : 0;
        const to = at === last ? end - last * size1 + 1 : buf.length;
        controller.enqueue(new Uint8Array(buf.subarray(from, to)));
        at++;
      },
    });
    return new Response(body, { status, headers });
  }
  const row = await db.one('select data from event_media where id = $1', [id]);
  return new Response(Buffer.from(row.data).subarray(start, end + 1), { status, headers });
}
