'use server';

import { redirect } from 'next/navigation';
import { db } from '@/lib/db.js';
import { guard, str, url } from '@/lib/guard.js';
import { can } from '@/lib/permissions.js';
import { requireUser } from '@/lib/auth.js';
import { isUuid } from '@/lib/format.js';
import { audit } from '@/lib/audit.js';
import { MAX_DETAILS, MAX_PENDING, REQUEST_KINDS, kindLabel } from '@/lib/requests.js';

// Where each kind of requester goes back to.
const BACK = { guest: (slug) => `/portal/${slug}/requests`, client: (slug) => `/client/${slug}` };

async function loadEvent(formData) {
  const eventId = str(formData, 'event_id');
  if (!isUuid(eventId)) redirect('/portal');
  const ev = await db.one('select id, slug, title from events where id = $1 and deleted_at is null', [eventId]);
  if (!ev) redirect('/portal');
  return ev;
}

// A guest (confirmed or attended) or a client asks the team for something.
export async function sendRequest(formData) {
  const ev = await loadEvent(formData);
  const source = str(formData, 'source') === 'client' ? 'client' : 'guest';
  const user = await guard('request.create', ev.id);
  if (source === 'client') {
    if (!(await can(user.id, 'report.view', ev.id))) redirect('/forbidden');
  } else {
    const ok = await db.one(`select 1 as ok from registrations where user_id = $1 and event_id = $2 and status in ('confirmed','attended')`, [user.id, ev.id]);
    if (!ok) redirect('/forbidden');
  }
  const back = BACK[source](ev.slug);
  const kind = REQUEST_KINDS.some((k) => k.key === str(formData, 'kind')) ? str(formData, 'kind') : 'other';
  const details = String(formData.get('details') ?? '').replace(/\r\n/g, '\n').trim().slice(0, MAX_DETAILS);
  if (details.length < 3) redirect(url(back, { error: 'Please tell us what you need.' }) + '#request');
  const needed = /^\d{4}-\d{2}-\d{2}$/.test(str(formData, 'needed_on')) ? str(formData, 'needed_on') : null;
  const open = (await db.one(`select count(*)::int as n from event_requests where event_id = $1 and user_id = $2 and status = 'pending'`, [ev.id, user.id])).n;
  if (open >= MAX_PENDING) redirect(url(back, { error: `You already have ${MAX_PENDING} requests waiting. Please wait for the team to answer, or cancel one.` }) + '#request');
  const row = await db.one(
    `insert into event_requests (event_id, user_id, source, kind, details, needed_on) values ($1,$2,$3,$4,$5,$6::date) returning id`,
    [ev.id, user.id, source, kind, details, needed]
  );
  await audit(db, user.id, 'requests.created', 'event', ev.id, { request_id: row.id, kind, source });
  redirect(url(back, { notice: 'Your request is sent. The team will answer here and you will see it in your notifications.' }) + '#request');
}

// The person who asked takes the request back, while nobody has answered it.
export async function cancelRequest(formData) {
  const user = await requireUser();
  const id = str(formData, 'id');
  if (!isUuid(id)) redirect('/portal');
  const r = await db.one(`select r.id, r.event_id, r.kind, r.source, r.status, r.user_id, e.slug from event_requests r join events e on e.id = r.event_id where r.id = $1`, [id]);
  if (!r || String(r.user_id) !== String(user.id)) redirect('/forbidden');
  const back = BACK[r.source](r.slug);
  if (r.status !== 'pending') redirect(url(back, { error: 'The team has already answered this request.' }) + '#request');
  await db.query(`update event_requests set status = 'cancelled' where id = $1 and status = 'pending'`, [r.id]);
  await audit(db, user.id, 'requests.cancelled', 'event', r.event_id, { request_id: r.id, kind: r.kind });
  redirect(url(back, { notice: 'Your request is cancelled.' }) + '#request');
}

// The team answers: approve or decline, with a short reply the person sees.
export async function decideRequest(formData) {
  const id = str(formData, 'id');
  if (!isUuid(id)) redirect('/admin/events');
  const r = await db.one(`select r.id, r.event_id, r.kind, r.status, r.user_id, e.slug, u.full_name as who from event_requests r join events e on e.id = r.event_id join users u on u.id = r.user_id where r.id = $1`, [id]);
  if (!r) redirect('/admin/events');
  const actor = await guard('request.manage', r.event_id);
  const back = `/admin/events/${r.slug}/requests`;
  const decision = str(formData, 'decision') === 'approve' ? 'approved' : str(formData, 'decision') === 'decline' ? 'declined' : '';
  if (!decision) redirect(url(back, { error: 'Choose Approve or Decline.' }));
  if (r.status !== 'pending') redirect(url(back, { error: 'This request has already been answered or was cancelled.' }));
  const reply = String(formData.get('reply') ?? '').replace(/\r\n/g, '\n').trim().slice(0, 500);
  await db.query(
    `update event_requests set status = $2, reply = $3, decided_by = $4, decided_at = now() where id = $1 and status = 'pending'`,
    [r.id, decision, reply, actor.id]
  );
  await audit(db, actor.id, decision === 'approved' ? 'requests.approved' : 'requests.declined', 'event', r.event_id, { request_id: r.id, kind: r.kind, who: r.who || '', reply: Boolean(reply) });
  redirect(url(back, { notice: `${kindLabel(r.kind)} request ${decision}. ${r.who || 'The person'} is told in their notifications.` }));
}
