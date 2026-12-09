import { getCurrentUser } from '@/lib/auth.js';
import { can } from '@/lib/permissions.js';
import { db } from '@/lib/db.js';
import { audit } from '@/lib/audit.js';
import { isUuid } from '@/lib/format.js';
import { isPhotoId, unseal } from '@/lib/docstore.js';
import { renderCard, renderPart } from '@/lib/deskview.js';

export const dynamic = 'force-dynamic';
export const maxDuration = 60; // finding a face on an ID can take a while the first time

// What the registration desk sees of an ID document: the whole card blurred beyond reading with only the face and the printed name sharp (?part=card),
// or just the face (?part=face) or the thin strip with the printed name (?part=name). The unblurred rest of the document is never sent.
// Needs reception.id_check for the event, and only documents that carry a photo are used.
export async function GET(req, { params }) {
  const { id } = await params;
  const part = new URL(req.url).searchParams.get('part') || 'card';
  if (part !== 'card' && part !== 'face' && part !== 'name') return new Response('Unknown part.', { status: 400 });
  const user = await getCurrentUser();
  if (!user || user.must_change_password) return new Response('Please log in.', { status: 401 });
  const d = isUuid(id) ? await db.one('select * from guest_documents where id = $1', [id]) : null;
  if (!d || d.status === 'rejected') return new Response('Not found.', { status: 404 });
  if (!isPhotoId(d)) return new Response('Not allowed.', { status: 403 });
  // The registration desk (reception.id_check) sees this; the people who mark it (document.review, document.original) preview it.
  const desk = await can(user.id, 'reception.id_check', d.event_id);
  const marker = (await can(user.id, 'document.review', d.event_id)) || (await can(user.id, 'document.original', d.event_id));
  if (!desk && !marker) return new Response('Not allowed.', { status: 403 });
  let out = null;
  try {
    out = part === 'card' ? await renderCard(unseal(d.blob), d) : await renderPart(unseal(d.blob), d, part);
  } catch {
    out = null;
  }
  if (!out) return new Response('No picture.', { status: 404 });
  if (part === 'card' && desk && !marker) await audit(db, user.id, 'document.viewed', 'event', d.event_id, { document: d.id, via: 'desk' });
  return new Response(out, {
    headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' },
  });
}
