import { db } from '@/lib/db.js';
import { getCurrentUser } from '@/lib/auth.js';

export const dynamic = 'force-dynamic';

// The hero picture uploaded for an event's public page. Anyone may see it once the event page is live; a draft's picture needs a login.
// The address carries ?v=<time>, so a new picture gets a new address and the old one can be cached for a long time.
export async function GET(_req, { params }) {
  const { slug } = await params;
  const row = await db.one(
    `select c.mime, c.data, e.status from event_cover_images c join events e on e.id = c.event_id where e.slug = $1 and e.deleted_at is null`,
    [String(slug || '')]
  );
  if (!row) return new Response('Not found.', { status: 404 });
  if (row.status === 'draft' && !(await getCurrentUser())) return new Response('Not found.', { status: 404 });
  return new Response(Buffer.from(row.data), {
    headers: {
      'Content-Type': row.mime,
      'Cache-Control': row.status === 'draft' ? 'private, no-store' : 'public, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
