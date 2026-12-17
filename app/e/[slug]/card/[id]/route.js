import { db } from '@/lib/db.js';
import { getCurrentUser } from '@/lib/auth.js';
import { isUuid } from '@/lib/format.js';

export const dynamic = 'force-dynamic';

// The picture above a card's title on the public page. It is served only while the card's picture switch is on, and (like the hero) a draft event's pictures need a login.
export async function GET(_req, { params }) {
  const { slug, id } = await params;
  if (!isUuid(String(id || ''))) return new Response('Not found.', { status: 404 });
  const row = await db.one(
    `select c.image_mime as mime, c.image_data as data, c.show_image, e.status
       from event_cards c join events e on e.id = c.event_id
      where c.id = $1 and e.slug = $2 and e.deleted_at is null and c.image_data is not null`,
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
