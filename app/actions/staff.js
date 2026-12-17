'use server';

import { redirect } from 'next/navigation';
import { db } from '@/lib/db.js';
import { guard, str, url } from '@/lib/guard.js';
import { isUuid } from '@/lib/format.js';
import { audit } from '@/lib/audit.js';
import { syncGuestFromRegistration } from '@/lib/guestsync.js';
import { readPass } from '@/lib/qrpass.js';
import { can } from '@/lib/permissions.js';
import { eventFeatures } from '@/lib/features.js';
import { docLabel, isPhotoId, photoIdsFor } from '@/lib/docstore.js';
import { deskDocsFor } from '@/lib/deskview.js';

// Check a person in (or undo it) on event day.
export async function toggleCheckIn(formData) {
  const id = str(formData, 'id');
  const returnTo = str(formData, 'return_to');
  const safe = /^\/(staff|admin\/events)\/[a-z0-9-]+/.test(returnTo) ? returnTo.split('?')[0] : '/staff';
  if (!isUuid(id)) redirect('/forbidden');
  const reg = await db.one('select id, event_id, status from registrations where id = $1', [id]);
  if (!reg) redirect('/forbidden');
  const user = await guard('registration.checkin', reg.event_id);
  const q = str(formData, 'q');
  if (!['confirmed', 'attended'].includes(reg.status)) {
    redirect(url(safe, { error: 'Only confirmed registrations can be checked in.', q }));
  }
  const checkingIn = reg.status === 'confirmed';
  await db.query(`update registrations set status = $2, checked_in_at = ${checkingIn ? 'now()' : 'null'} where id = $1`, [id, checkingIn ? 'attended' : 'confirmed']);
  await syncGuestFromRegistration(db, id);
  await audit(db, user.id, checkingIn ? 'registration.checked_in' : 'registration.check_in_undone', 'registration', id);
  redirect(url(safe, { q }));
}

// Registration desk: mark a guest or host as arrived (or undo it). Works on the guest list, so it covers hosts too.
export async function toggleArrival(formData) {
  const id = str(formData, 'id');
  const returnTo = str(formData, 'return_to');
  const safe = /^\/(reception|staff)\/[a-z0-9-]+/.test(returnTo) ? returnTo.split('?')[0] : '/reception';
  if (!isUuid(id)) redirect('/forbidden');
  const g = await db.one('select id, event_id, status, registration_id, full_name from guests where id = $1', [id]);
  if (!g) redirect('/forbidden');
  const user = await guard('reception.desk', g.event_id);
  const extra = { q: str(formData, 'q'), show: str(formData, 'show') };
  if (g.status === 'not_attended') redirect(url(safe, { ...extra, error: `${g.full_name} is marked "not attended". Ask the event team to change that first.` }));
  const arriving = g.status !== 'attended';
  await db.tx(async (t) => {
    await t.query('update guests set status = $2 where id = $1', [g.id, arriving ? 'attended' : 'confirmed']);
    // Keep the registration in step when this guest came from one.
    if (g.registration_id) {
      await t.query(
        `update registrations set status = $2, checked_in_at = ${arriving ? 'now()' : 'null'} where id = $1 and status in ('confirmed','attended')`,
        [g.registration_id, arriving ? 'attended' : 'confirmed']
      );
    }
    await audit(t, user.id, arriving ? 'guest.arrived' : 'guest.arrival_undone', 'guest', g.id, { event: g.event_id });
  });
  redirect(url(safe, extra));
}

// Registration desk: a scanned (or typed) QR pass marks the person as arrived. It answers with a small result the scanner shows on screen.
// Scanning someone who is already in never undoes anything; it just says so.
// With the reception.id_check permission and the Documents module on, a guest who has an ID picture on file is NOT checked in yet:
// the answer is kind "verify" with the picture, and the desk confirms the face with confirmArrival below. A guest with no ID on file is checked in as before, and the result says so.
// What the desk is shown depends on who is asking:
//   - the registration desk gets the ID card BLURRED beyond reading, with only the face (and the printed name, if one was marked) sharp, plus the face enlarged and the name the guest registered with. The server blurs it; the original never leaves the server.
//   - Hotel reception (document.original) gets the document exactly as uploaded.
// A guest whose ID the desk cannot show (no photo, a PDF that cannot be cut, no face found and none marked) is checked in with a note in the log.
async function idDocsFor(user, event, g) {
  const photos = await photoIdsFor(g);
  if (!photos.length) return { view: 'desk', docs: [], noId: true, noPicture: false };
  if (await can(user.id, 'document.original', event.id)) return { view: 'original', docs: photos, noId: false, noPicture: false };
  const docs = await deskDocsFor(g, isPhotoId);
  return { view: 'desk', docs, noId: false, noPicture: docs.length === 0 };
}
const shape = (docs, view) => docs.map((d) => ({ id: d.id, label: docLabel(d), mime: d.mime, view, hasName: view === 'desk' && !!d.hasName }));

export async function scanArrival(slug, code) {
  const event = await db.one('select id from events where slug = $1 and deleted_at is null', [String(slug || '')]);
  if (!event) return { ok: false, kind: 'invalid', message: 'Event not found.' };
  const user = await guard('reception.desk', event.id);
  const id = readPass(code);
  if (!id) return { ok: false, kind: 'invalid', message: 'This is not a valid pass.' };
  const g = await db.one('select id, event_id, status, registration_id, full_name, company, designation, side from guests where id = $1', [id]);
  if (!g) return { ok: false, kind: 'invalid', message: 'This pass is not on any guest list.' };
  if (g.event_id !== event.id) return { ok: false, kind: 'other_event', message: 'This pass is for a different event.' };
  const who = { name: g.full_name, company: g.company || '', designation: g.designation || '', side: g.side };
  if (g.status === 'not_attended') return { ok: false, kind: 'not_attending', ...who, message: `${g.full_name} is marked "not attended". Ask the event team.` };
  if (g.status === 'attended') return { ok: true, kind: 'already', ...who, message: `${g.full_name} has already arrived.` };

  let noId = false;
  let noPicture = false;
  if ((await can(user.id, 'reception.id_check', event.id)) && (await eventFeatures(event.id)).has('documents')) {
    const r = await idDocsFor(user, event, g);
    if (r.docs.length) {
      const msg = r.view === 'original' ? 'Check the person against the ID document.' : 'Check the face against the picture from the ID.';
      return { ok: true, kind: 'verify', guestId: g.id, ...who, view: r.view, docs: shape(r.docs, r.view), message: msg };
    }
    noId = r.noId;
    noPicture = r.noPicture;
  }
  await db.tx(async (t) => {
    await t.query("update guests set status = 'attended' where id = $1", [g.id]);
    if (g.registration_id) await t.query("update registrations set status = 'attended', checked_in_at = now() where id = $1 and status in ('confirmed','attended')", [g.registration_id]);
    if (noId) await audit(t, user.id, 'guest.id_checked', 'guest', g.id, { event: g.event_id, via: 'qr', reason: 'no ID on file' });
    else if (noPicture) await audit(t, user.id, 'guest.id_checked', 'guest', g.id, { event: g.event_id, via: 'qr', reason: 'no usable ID picture' });
    else await audit(t, user.id, 'guest.arrived', 'guest', g.id, { event: g.event_id, via: 'qr' });
  });
  return { ok: true, kind: 'arrived', noId, noPicture, ...who, message: `${g.full_name} is in.` };
}

// Registration desk: the second step after scanArrival answered "verify". The desk looked at the ID picture and at the person.
//   decision "matched"  -> the guest is checked in and the audit log records who matched the face.
//   decision "mismatch" -> the guest is NOT checked in and the audit log records the report, so the event team can follow up.
export async function confirmArrival(slug, guestId, decision) {
  const event = await db.one('select id from events where slug = $1 and deleted_at is null', [String(slug || '')]);
  if (!event) return { ok: false, kind: 'invalid', message: 'Event not found.' };
  const user = await guard('reception.desk', event.id);
  if (!(await can(user.id, 'reception.id_check', event.id))) return { ok: false, kind: 'invalid', message: 'You are not allowed to confirm ID matches.' };
  if (!isUuid(guestId) || !['matched', 'mismatch'].includes(decision)) return { ok: false, kind: 'invalid', message: 'This request was not understood.' };
  const g = await db.one('select id, event_id, status, registration_id, full_name, company, designation, side from guests where id = $1', [guestId]);
  if (!g || g.event_id !== event.id) return { ok: false, kind: 'invalid', message: 'This guest is not on this event.' };
  const who = { name: g.full_name, company: g.company || '', designation: g.designation || '', side: g.side };
  if (g.status === 'not_attended') return { ok: false, kind: 'not_attending', ...who, message: `${g.full_name} is marked "not attended". Ask the event team.` };
  if (g.status === 'attended') return { ok: true, kind: 'already', ...who, message: `${g.full_name} has already arrived.` };
  const { docs } = await idDocsFor(user, event, g);
  if (!docs.length) return { ok: false, kind: 'invalid', ...who, message: 'There is no ID picture on file for this guest any more.' };
  if (decision === 'mismatch') {
    await audit(db, user.id, 'guest.id_mismatch', 'guest', g.id, { event: g.event_id, via: 'qr', document: docs[0].id });
    return { ok: false, kind: 'mismatch', ...who, message: `The face does not match the ID, so ${g.full_name} was not checked in. Ask the event team to look into it.` };
  }
  await db.tx(async (t) => {
    await t.query("update guests set status = 'attended' where id = $1", [g.id]);
    if (g.registration_id) await t.query("update registrations set status = 'attended', checked_in_at = now() where id = $1 and status in ('confirmed','attended')", [g.registration_id]);
    await audit(t, user.id, 'guest.id_matched', 'guest', g.id, { event: g.event_id, via: 'qr', document: docs[0].id });
  });
  return { ok: true, kind: 'arrived', matched: true, ...who, message: `${g.full_name} is in. Face matched with the ID.` };
}
