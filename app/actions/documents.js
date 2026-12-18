'use server';

import { redirect } from 'next/navigation';
import { after } from 'next/server';
import { db } from '@/lib/db.js';
import { guard, str, url } from '@/lib/guard.js';
import { requireUser } from '@/lib/auth.js';
import { can } from '@/lib/permissions.js';
import { audit } from '@/lib/audit.js';
import { isEmail, isUuid } from '@/lib/format.js';
import { eventFeatures } from '@/lib/features.js';
import { getSetting } from '@/lib/settings.js';
import { DOC_LABEL, MAX_DOC_BYTES, isPhotoId, kindFor, purgeExpiredDocuments, seal, slotOf, sniff } from '@/lib/docstore.js';
import { autoFindFace, cleanFace, cleanName, isImageMime } from '@/lib/deskview.js';
import { backTo, eventById, eventGuest } from '@/lib/eventtools.js';
import { drainQueue, drainText, getMail, mailBudget, render, sendEmail } from '@/lib/mail.js';
import { baseVars } from '@/lib/bulksend.js';

// Every export here is callable from the browser, so each one checks its own permission.

// The person a Documents row is about: someone on the Guests or Hosts list (guest_id), or, from older forms, a registration.
async function docPerson(eventId, formData) {
  const gid = str(formData, 'guest_id');
  if (gid) { const g = await eventGuest(eventId, gid); return g ? { guest_id: g.id, registration_id: g.registration_id, user_id: g.user_id } : null; }
  const rid = str(formData, 'registration_id');
  const reg = isUuid(rid) ? await db.one('select id, user_id from registrations where id = $1 and event_id = $2', [rid, eventId]) : null;
  if (!reg) return null;
  const g = await db.one('select id from guests where event_id = $1 and registration_id = $2', [eventId, reg.id]);
  return { guest_id: g ? g.id : null, registration_id: reg.id, user_id: reg.user_id };
}

/* ---------- The guest uploads and removes their own document ---------- */

export async function uploadDocument(formData) {
  const user = await requireUser();
  const e = await eventById(str(formData, 'event_id'));
  const back = (p) => url(`/portal/${e.slug}/documents`, p);
  const reg = await db.one(`select id, status from registrations where event_id = $1 and user_id = $2`, [e.id, user.id]);
  if (!reg || !['confirmed', 'attended'].includes(reg.status) || !(await can(user.id, 'portal.view', e.id))) redirect('/forbidden');
  if (!(await eventFeatures(e.id)).has('documents')) redirect('/forbidden');

  const type = str(formData, 'doc_type');
  const slot = slotOf(type);
  if (!slot) redirect(back({ error: 'Please choose which document you are uploading.' }));
  const kind_ = kindFor(slot, str(formData, 'kind'));
  if (formData.get('consent') !== 'on') redirect(back({ error: 'Please tick the box to agree that we may keep this document for the hotel check-in.' }));
  const file = formData.get('file');
  if (!file || typeof file === 'string' || !file.size) redirect(back({ error: 'Please choose a file to upload.' }));
  if (file.size > MAX_DOC_BYTES) redirect(back({ error: 'That file is too large. The limit is 4 MB.' }));
  const buf = Buffer.from(await file.arrayBuffer());
  const kind = sniff(buf);
  if (!kind) redirect(back({ error: 'Please upload a PDF, JPG or PNG file.' }));

  const days = Math.max(1, Number(await getSetting('document_retention_days')) || 30);
  const base = e.ends_at || e.starts_at || new Date();
  const deleteAfter = new Date(new Date(base).getTime() + days * 86400 * 1000);
  const safeName = String(file.name || `document.${kind.ext}`).replace(/[^\w.\- ]+/g, '_').slice(0, 80);
  const myGuest = await db.one('select id from guests where event_id = $1 and registration_id = $2', [e.id, reg.id]);
  const saved = await db.one(
    `insert into guest_documents (event_id, registration_id, user_id, doc_type, file_name, mime, size, blob, consented_at, delete_after, guest_id, kind)
     values ($1,$2,$3,$4,$5,$6,$7,$8,now(),$9::timestamptz,$10,$11)
     on conflict (registration_id, doc_type) do update set
       kind = excluded.kind, file_name = excluded.file_name, mime = excluded.mime, size = excluded.size, blob = excluded.blob,
       status = 'uploaded', note = '', consented_at = now(), uploaded_at = now(), delete_after = excluded.delete_after,
       reviewed_by = null, reviewed_at = null, desk_face = null, desk_name = null, desk_source = null, desk_checked_at = null, desk_by = null
     returning id`,
    [e.id, reg.id, user.id, type, safeName, kind.mime, buf.length, seal(buf), deleteAfter.toISOString(), myGuest ? myGuest.id : null, kind_]
  );
  // Find the face for the registration desk after the guest has their answer (it takes a moment); the desk also searches on the first scan if this did not run.
  after(() => autoFindFace(saved.id));
  await audit(db, user.id, 'document.uploaded', 'event', e.id, { type });
  redirect(back({ notice: `Document ${slot.n} (${slot.title}) uploaded. The team will check it before your hotel check-in.` }));
}

export async function deleteMyDocument(formData) {
  const user = await requireUser();
  const id = str(formData, 'id');
  const d = isUuid(id) ? await db.one('select d.id, d.status, d.event_id, e.slug from guest_documents d join events e on e.id = d.event_id where d.id = $1 and d.user_id = $2', [id, user.id]) : null;
  if (!d) redirect('/forbidden');
  if (d.status === 'verified') redirect(url(`/portal/${d.slug}/documents`, { error: 'A verified document cannot be removed here. Ask the team if you need it deleted.' }));
  await db.query('delete from guest_documents where id = $1', [d.id]);
  await audit(db, user.id, 'document.deleted', 'event', d.event_id, { by: 'guest' });
  redirect(url(`/portal/${d.slug}/documents`, { notice: 'Your document was deleted.' }));
}

/* ---------- The team reviews (document.review) ---------- */

export async function reviewDocument(formData) {
  const e = await eventById(str(formData, 'event_id'));
  const actor = await guard('document.review', e.id);
  const id = str(formData, 'id');
  const decision = str(formData, 'decision');
  const d = isUuid(id) ? await db.one('select id from guest_documents where id = $1 and event_id = $2', [id, e.id]) : null;
  const back = (p) => backTo(e, formData, p, 'documents');
  if (!d || !['verify', 'reject', 'delete'].includes(decision)) redirect(back({ error: 'Document not found.' }));
  if (decision === 'delete') {
    await db.query('delete from guest_documents where id = $1', [d.id]);
    await audit(db, actor.id, 'document.deleted', 'event', e.id, { by: 'team' });
    redirect(back({ notice: 'Document deleted.' }));
  }
  await db.query(
    `update guest_documents set status = $2, note = $3, reviewed_by = $4, reviewed_at = now() where id = $1`,
    [d.id, decision === 'verify' ? 'verified' : 'rejected', str(formData, 'note'), actor.id]
  );
  await audit(db, actor.id, decision === 'verify' ? 'document.verified' : 'document.rejected', 'event', e.id);
  redirect(back({ notice: decision === 'verify' ? 'Marked as verified.' : 'Marked as rejected. The guest sees the note and can upload again.' }));
}

// The last column of the Documents tab: mark every document of one guest as checked (or undo it).
export async function setGuestChecked(formData) {
  const e = await eventById(str(formData, 'event_id'));
  const actor = await guard('document.review', e.id);
  const back = (p) => backTo(e, formData, p, 'documents');
  const who = await docPerson(e.id, formData);
  if (!who) redirect(back({ error: 'Guest not found.' }));
  const on = str(formData, 'checked') === '1';
  if (on) {
    await db.query(`update guest_documents set status = 'verified', reviewed_by = $2, reviewed_at = now() where event_id = $3 and (guest_id = $1 or registration_id = $4)`, [who.guest_id, actor.id, e.id, who.registration_id]);
  } else {
    await db.query(`update guest_documents set status = 'uploaded', reviewed_by = null, reviewed_at = null where event_id = $2 and (guest_id = $1 or registration_id = $3)`, [who.guest_id, e.id, who.registration_id]);
  }
  await audit(db, actor.id, on ? 'document.verified' : 'document.unchecked', 'event', e.id);
  redirect(back({ notice: on ? 'Marked as checked.' : 'Check removed.' }));
}

// The team uploads a document for a confirmed guest (for example one they sent on WhatsApp), for the hotel pre-check-in.
export async function uploadDocumentForGuest(formData) {
  const e = await eventById(str(formData, 'event_id'));
  const actor = await guard('document.review', e.id);
  const back = (p) => backTo(e, formData, p, 'documents');
  if (!(await eventFeatures(e.id)).has('documents')) redirect('/forbidden');
  const who = await docPerson(e.id, formData);
  if (!who) redirect(back({ error: 'Choose a guest or host to upload for.' }));
  const type = str(formData, 'doc_type');
  const slot = slotOf(type);
  if (!slot) redirect(back({ error: 'Please choose which document you are uploading.' }));
  const kind_ = kindFor(slot, str(formData, 'kind'));
  if (formData.get('consent') !== 'on') redirect(back({ error: 'Please tick the box to confirm the guest agreed that we keep this document for the hotel check-in.' }));
  const file = formData.get('file');
  if (!file || typeof file === 'string' || !file.size) redirect(back({ error: 'Please choose a file to upload.' }));
  if (file.size > MAX_DOC_BYTES) redirect(back({ error: 'That file is too large. The limit is 4 MB.' }));
  const buf = Buffer.from(await file.arrayBuffer());
  const kind = sniff(buf);
  if (!kind) redirect(back({ error: 'Please upload a PDF, JPG or PNG file.' }));
  const days = Math.max(1, Number(await getSetting('document_retention_days')) || 30);
  const base = e.ends_at || e.starts_at || new Date();
  const deleteAfter = new Date(new Date(base).getTime() + days * 86400 * 1000);
  const safeName = String(file.name || `document.${kind.ext}`).replace(/[^\w.\- ]+/g, '_').slice(0, 80);
  const verified = formData.get('verified') === 'on';
  const conflict = who.guest_id ? '(guest_id, doc_type)' : '(registration_id, doc_type)';
  const saved = await db.one(
    `insert into guest_documents (event_id, registration_id, user_id, guest_id, doc_type, file_name, mime, size, blob, consented_at, delete_after, status, reviewed_by, reviewed_at, kind)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,now(),$10::timestamptz,$11,$12,$13,$14)
     on conflict ${conflict} do update set
       kind = excluded.kind, file_name = excluded.file_name, mime = excluded.mime, size = excluded.size, blob = excluded.blob,
       status = excluded.status, note = '', consented_at = now(), uploaded_at = now(), delete_after = excluded.delete_after,
       reviewed_by = excluded.reviewed_by, reviewed_at = excluded.reviewed_at,
       desk_face = null, desk_name = null, desk_source = null, desk_checked_at = null, desk_by = null
     returning id`,
    [e.id, who.registration_id, who.user_id, who.guest_id, type, safeName, kind.mime, buf.length, seal(buf), deleteAfter.toISOString(), verified ? 'verified' : 'uploaded', verified ? actor.id : null, verified ? new Date().toISOString() : null, kind_]
  );
  after(() => autoFindFace(saved.id));
  await audit(db, actor.id, 'document.uploaded', 'event', e.id, { type, by: 'team' });
  redirect(back({ notice: `Document ${slot.n} (${slot.title}) uploaded${verified ? ' and marked as verified' : ''}.` }));
}

// Runs the retention rule now (it also runs whenever the Documents tab or the Platform page is opened).
export async function purgeDocumentsNow() {
  const actor = await guard('platform.manage');
  const n = await purgeExpiredDocuments();
  await audit(db, actor.id, 'document.purged', 'platform', 'documents', { removed: n });
  redirect(url('/admin/platform', { notice: n ? `${n} expired ${n === 1 ? 'document was' : 'documents were'} deleted.` : 'No documents are past their retention date.' }));
}

/* ---------- The face and name the registration desk is shown ---------- */
// Done by the event team (document.review) or hotel reception (document.original): the people who may open the original anyway.

async function deskDoc(formData) {
  const user = await requireUser();
  const id = str(formData, 'id');
  const d = isUuid(id) ? await db.one('select id, event_id, doc_type, kind, mime from guest_documents where id = $1', [id]) : null;
  if (!d || !((await can(user.id, 'document.review', d.event_id)) || (await can(user.id, 'document.original', d.event_id)))) redirect('/forbidden');
  return { user, d, back: (p) => url(`/documents/${d.id}/mark`, p) };
}
const json = (s) => { try { return s ? JSON.parse(s) : null; } catch { return null; } };

// Save the boxes drawn on the document: the face (needed) and, if wanted, the strip with the printed name.
export async function saveDeskView(formData) {
  const { user, d, back } = await deskDoc(formData);
  if (!isImageMime(d.mime) || !isPhotoId(d)) redirect(back({ error: 'Only a photo or scan (JPG or PNG) of a document with a picture on it can be cut for the desk.' }));
  const face = cleanFace(json(str(formData, 'face')));
  if (!face) redirect(back({ error: 'Please draw a box around the face. It cannot cover most of the document.' }));
  const rawName = str(formData, 'name');
  const name = rawName ? cleanName(json(rawName)) : null;
  if (rawName && !name) redirect(back({ error: 'The name strip is too big. Draw a thin box around just the printed name.' }));
  await db.query(
    `update guest_documents set desk_face = $2::jsonb, desk_name = $3::jsonb, desk_source = 'manual', desk_checked_at = now(), desk_by = $4 where id = $1`,
    [d.id, JSON.stringify(face), name ? JSON.stringify(name) : null, user.id]
  );
  await audit(db, user.id, 'document.desk_marked', 'event', d.event_id, { document: d.id, source: 'manual', name: !!name });
  redirect(back({ notice: 'Saved. From now on the registration desk sees the card blurred, with only the part you marked' + (name ? ' and the name strip' : '') + ' clear.' }));
}

// Throw away what was marked and let the server look for the face again.
export async function searchDeskFace(formData) {
  const { user, d, back } = await deskDoc(formData);
  await db.query(`update guest_documents set desk_face = null, desk_name = null, desk_source = null, desk_checked_at = null, desk_by = null where id = $1`, [d.id]);
  const found = isImageMime(d.mime) ? await autoFindFace(d.id, 25000) : null;
  await audit(db, user.id, 'document.desk_marked', 'event', d.event_id, { document: d.id, source: 'auto', found: !!found });
  redirect(back(found ? { notice: 'A face was found. Check the box below and adjust it if needed.' } : { error: 'No face could be found on this document. Draw the box by hand.' }));
}

// The Documents tab: email the "please upload your ID" reminder to the people ticked in the list (or to the one whose Email button was pressed).
// The wording is the "documents reminder" sample (it can be changed on the Emails page). Needs the Email permission as well as Documents.
const REMINDER_FALLBACK = {
  subject: 'Please upload your ID for {{event}}',
  body: 'Hi {{name}},\n\nSo that the hotel can check you in quickly, please upload a scan or photo of your ID in your event page:\n{{login_url}}\n\nEventora',
};
export async function sendDocumentReminders(formData) {
  const e = await eventById(str(formData, 'event_id'));
  const actor = await guard('document.review', e.id);
  const back = (p) => backTo(e, formData, p, 'documents');
  if (!(await can(actor.id, 'email.send', e.id))) redirect(back({ error: 'You do not have permission to send emails for this event.' }));
  const ids = [...new Set(formData.getAll('guest_id').map(String).filter(isUuid))];
  if (!ids.length) redirect(back({ error: 'Tick at least one person first.' }));
  if (ids.length > 500) redirect(back({ error: 'Please pick at most 500 people at a time.' }));
  const people = await db.rows(`select id, full_name, email, company, status from guests where event_id = $1 and id = any($2::uuid[]) order by full_name`, [e.id, ids]);
  const reachable = people.filter((p) => isEmail(String(p.email || '').trim()));
  const noEmail = ids.length - reachable.length;
  if (!reachable.length) redirect(back({ error: ids.length === 1 ? 'This person has no email address, so there is nobody to email.' : 'None of the people you ticked has an email address.' }));
  const t = (await db.one(`select subject, body from email_templates where key = 'bulk_documents_reminder'`)) || REMINDER_FALLBACK;
  const base = baseVars(e);
  const startedAt = Date.now();
  for (const p of reachable) {
    const email = String(p.email).trim().toLowerCase();
    const vars = { ...base, name: p.full_name || 'there', email, company: p.company || '', status: p.status || '' };
    await sendEmail({ to: email, subject: render(t.subject, vars), body: render(t.body, vars), templateKey: 'bulk', eventId: e.id, defer: true });
  }
  const skippedBit = noEmail ? ` ${noEmail} ${noEmail === 1 ? 'person has' : 'people have'} no email address and ${noEmail === 1 ? 'was' : 'were'} skipped.` : '';
  if (!(await getMail()).on) {
    await audit(db, actor.id, 'email.document_reminder', 'event', e.id, { people: reachable.length, sent: 0 });
    redirect(back({ notice: `Saved ${reachable.length} reminder${reachable.length === 1 ? '' : 's'}. Nothing was sent because no mail service is set up yet (see Admin > Emails).${skippedBit}` }));
  }
  const drain = await drainQueue({ eventId: e.id, deadline: startedAt + mailBudget() });
  await audit(db, actor.id, 'email.document_reminder', 'event', e.id, { people: reachable.length, sent: drain.sent, failed: drain.failed, waiting: drain.left });
  const all = drain.sent === reachable.length && !drain.failed && !drain.left;
  const who = reachable.length === 1 ? (reachable[0].full_name || reachable[0].email) : `${reachable.length} people`;
  redirect(back(all ? { notice: `Reminder sent to ${who}.${skippedBit}` } : { notice: `${drainText(drain)}${skippedBit}` }));
}
