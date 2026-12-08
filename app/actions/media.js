'use server';

import { redirect } from 'next/navigation';
import { db } from '@/lib/db.js';
import { str, url } from '@/lib/guard.js';
import { requireUser } from '@/lib/auth.js';
import { can } from '@/lib/permissions.js';
import { audit } from '@/lib/audit.js';
import { isUuid } from '@/lib/format.js';
import { mediaMeta, removeBytes } from '@/lib/media.js';

// A photographer removes their own upload; someone who can edit the event can remove any.
export async function deleteMedia(formData) {
  const user = await requireUser();
  const id = str(formData, 'id');
  const m = isUuid(id) ? await mediaMeta(id) : null;
  if (!m) redirect('/forbidden');
  const mine = m.uploader_id === user.id && (await can(user.id, 'photo.upload', m.event_id));
  if (!mine && !(await can(user.id, 'event.edit', m.event_id))) redirect('/forbidden');
  const ev = await db.one('select slug from events where id = $1', [m.event_id]);
  await db.query('delete from event_media where id = $1', [id]);
  await removeBytes(m);
  await audit(db, user.id, 'media.deleted', 'event', m.event_id, { kind: m.kind, name: m.file_name });
  // Back to the same view: the event filter the photographer was on ('all' or one event), else this file's event.
  const back = str(formData, 'event');
  redirect(url('/photographer', { event: back || ev?.slug, sort: str(formData, 'sort'), type: str(formData, 'type'), notice: `${m.kind === 'video' ? 'Video' : 'Photo'} removed.` }));
}
