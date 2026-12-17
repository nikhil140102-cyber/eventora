import { db } from '@/lib/db.js';
import { getCurrentUser } from '@/lib/auth.js';
import { isUuid } from '@/lib/format.js';

export const dynamic = 'force-dynamic';

// A speaker's photo for the public page. It is served only while the speaker's "Show photo" switch is on, and (like the hero) a draft event's photos need a login.
export async function GET(_req, { params }) {
  const { slug, id } = await params;
  if (!isUuid(String(id || ''))) return new Response('Not found.', { status: 404 });
  const row = await db.one(
    `select s.image_mime as mime, s.image_data as data, s.show_image, e.status
       from event_speakers s join events e on e.id = s.event_id
      where s.id = $1 and e.slug = $2 and e.deleted_at is null and s.image_data is not null`,
    [id, String(slug || '')]
  );
  if (!row || !row.show_image) return new Response('Not found.', { status: 404 });
  if (row.status === 'draft' && !(await getCurrentUser())) return new Response('Not found.', { status: 404 });
  return new Response(Buffer.from(row.data), {
    headers: {
      'Content-Type': row.mime,
      'Cache-Control': row.status === 'draft' ? 'private, no-store' : 'public, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
