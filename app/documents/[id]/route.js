import { getCurrentUser } from '@/lib/auth.js';
import { can } from '@/lib/permissions.js';
import { db } from '@/lib/db.js';
import { audit } from '@/lib/audit.js';
import { isUuid } from '@/lib/format.js';
import { unseal } from '@/lib/docstore.js';

export const dynamic = 'force-dynamic';

// The only way to read an ID document exactly as it was uploaded: the person who uploaded it, the team with document.review for that event,
// or hotel reception (document.original) for that event. The registration desk never gets the original: it sees a cut-out of the face
// only (see /documents/<id>/desk).
export async function GET(_req, { params }) {
  const { id } = await params;
  const user = await getCurrentUser();
  if (!user || user.must_change_password) return new Response('Please log in.', { status: 401 });
  const d = isUuid(id) ? await db.one('select * from guest_documents where id = $1', [id]) : null;
  if (!d) return new Response('Not found.', { status: 404 });
  const mine = d.user_id === user.id;
  let via = '';
  if (!mine && !(await can(user.id, 'document.review', d.event_id))) {
    if (await can(user.id, 'document.original', d.event_id)) via = 'hotel';
    else return new Response('Not allowed.', { status: 403 });
  }
  if (!mine) await audit(db, user.id, 'document.viewed', 'event', d.event_id, via ? { document: d.id, via } : { document: d.id });
  let body;
  try {
    body = unseal(d.blob);
  } catch {
    return new Response('This document cannot be read (the encryption key changed).', { status: 500 });
  }
  return new Response(body, {
    headers: {
      'Content-Type': d.mime,
      'Content-Disposition': `inline; filename="${d.file_name.replace(/"/g, '')}"`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
