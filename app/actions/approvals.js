'use server';

import { redirect } from 'next/navigation';
import { db } from '@/lib/db.js';
import { guard, str } from '@/lib/guard.js';
import { syncGuestFromRegistration } from '@/lib/guestsync.js';
import { audit } from '@/lib/audit.js';
import { isUuid } from '@/lib/format.js';
import { backTo, eventById } from '@/lib/eventtools.js';
import { sendAcceptance, sendRejection } from '@/lib/approval.js';
import { isGuestOnly, issueGuestAccess } from '@/lib/guestaccess.js';

// Every export here is callable from the browser, so each one checks its own permission.

const LEAVES_TO_CONFIRMED = ['pending', 'waitlisted', 'rejected'];
const LEAVES_TO_REJECTED = ['pending', 'waitlisted', 'confirmed'];

export async function decideRegistration(formData) {
  const e = await eventById(str(formData, 'event_id'));
  const actor = await guard('registration.approve', e.id);
  const id = str(formData, 'id');
  const decision = str(formData, 'decision');
  const reg = isUuid(id) ? await db.one('select id, user_id, status from registrations where id = $1 and event_id = $2', [id, e.id]) : null;
  if (!reg || !['approve', 'reject'].includes(decision)) redirect(backTo(e, formData, { error: 'Registration not found.' }, 'registrations'));
  const to = decision === 'approve' ? 'confirmed' : 'rejected';
  const allowed = decision === 'approve' ? LEAVES_TO_CONFIRMED : LEAVES_TO_REJECTED;
  if (!allowed.includes(reg.status)) redirect(backTo(e, formData, { error: `A ${reg.status} registration cannot be ${decision === 'approve' ? 'accepted' : 'rejected'} from here.` }, 'registrations'));
  await db.query('update registrations set status = $2, decided_by = $3, decided_at = now() where id = $1', [reg.id, to, actor.id]);
  await syncGuestFromRegistration(db, reg.id);
  await audit(db, actor.id, `registration.${decision === 'approve' ? 'accepted' : 'rejected'}`, 'registration', reg.id);
  if (decision === 'approve') await sendAcceptance(e, reg.user_id);
  else await sendRejection(e, reg.user_id);
  redirect(backTo(e, formData, { notice: decision === 'approve' ? 'Accepted. The access email with a calendar invite was sent.' : 'Rejected. They were told by email.' }, 'registrations'));
}

export async function approveAllPending(formData) {
  const e = await eventById(str(formData, 'event_id'));
  const actor = await guard('registration.approve', e.id);
  const rows = await db.rows(`select id, user_id from registrations where event_id = $1 and status = 'pending' order by created_at limit 500`, [e.id]);
  for (const r of rows) {
    await db.query(`update registrations set status = 'confirmed', decided_by = $2, decided_at = now() where id = $1`, [r.id, actor.id]);
    await syncGuestFromRegistration(db, r.id);
    await sendAcceptance(e, r.user_id);
  }
  await audit(db, actor.id, 'registration.accepted_all', 'event', e.id, { count: rows.length });
  redirect(backTo(e, formData, rows.length ? { notice: `${rows.length} accepted. Each got the access email with a calendar invite.` } : { error: 'Nobody is waiting for approval.' }, 'registrations'));
}

// Gives a guest a fresh password and a new access period (15 days after the event), and shows it on the guest board.
export async function reissueGuestLogin(formData) {
  const e = await eventById(str(formData, 'event_id'));
  const actor = await guard('registration.resend_login', e.id);
  const id = str(formData, 'id');
  const reg = isUuid(id) ? await db.one(`select id, user_id, status from registrations where id = $1 and event_id = $2`, [id, e.id]) : null;
  if (!reg || !['confirmed', 'attended'].includes(reg.status)) redirect(`/admin/events/${e.slug}/boards?error=${encodeURIComponent('Only confirmed guests have a login.')}`);
  if (!(await isGuestOnly(reg.user_id))) redirect(`/admin/events/${e.slug}/boards?error=${encodeURIComponent('This person is part of the team. Their password is managed from the Users page.')}`);
  await issueGuestAccess(e, reg.user_id, { reset: true });
  await audit(db, actor.id, 'guest.login_reissued', 'registration', reg.id);
  redirect(`/admin/events/${e.slug}/boards?notice=${encodeURIComponent('New password issued. It is on the guest board.')}`);
}

// Guest boards: set a password the team typed for a confirmed guest (at least 8 characters). It is shown on the board.
export async function setGuestPassword(formData) {
  const e = await eventById(str(formData, 'event_id'));
  const actor = await guard('registration.resend_login', e.id);
  const id = str(formData, 'id');
  const pw = formData.get('password') ? String(formData.get('password')) : '';
  const bad = (m) => redirect(`/admin/events/${e.slug}/boards?error=${encodeURIComponent(m)}`);
  const reg = isUuid(id) ? await db.one(`select id, user_id, status from registrations where id = $1 and event_id = $2`, [id, e.id]) : null;
  if (!reg || !['confirmed', 'attended'].includes(reg.status)) bad('Only confirmed guests have a login.');
  if (pw.length < 8) bad('The password must be at least 8 characters.');
  if (!(await isGuestOnly(reg.user_id))) bad('This person is part of the team. Their password is managed from the Users page.');
  await issueGuestAccess(e, reg.user_id, { password: pw });
  await audit(db, actor.id, 'guest.password_set', 'registration', reg.id);
  redirect(`/admin/events/${e.slug}/boards?notice=${encodeURIComponent('Password set. It is on the guest board.')}`);
}
