'use server';

import { syncGuestFromRegistration } from '@/lib/guestsync.js';
import { redirect } from 'next/navigation';
import { db } from '@/lib/db.js';
import { guard, str, url } from '@/lib/guard.js';
import { fromInput, isEmail, isUuid, slugify } from '@/lib/format.js';
import { copyVenues, saveVenues } from '@/lib/venues.js';
import { binDays } from '@/lib/bin.js';
import { copySections } from '@/lib/sections.js';
import { copyPageContent } from '@/lib/pagecontent.js';
import { getOrg, can, canUseClient, clientFilter, isPlatformUser, seesAllClients } from '@/lib/permissions.js';
import { addClientMember, canManageUser, onlyClientOf } from '@/lib/clients.js';
import { sendAcceptance, sendGuestLogin, sendRejection } from '@/lib/approval.js';
import { isGuestOnly, issueGuestAccess, extendGuestAccess } from '@/lib/guestaccess.js';
import { audit } from '@/lib/audit.js';
import { hashPassword, randomPassword } from '@/lib/passwords.js';
import { issueTemporaryLogin, setChosenPassword } from '@/lib/credentials.js';
import { registerAttendee } from '@/lib/registration.js';
import { createGuestLogin, createLoginsFor } from '@/lib/guestlogins.js';
import { MERGE_ANSWERS, extraQuestions, readExtra } from '@/lib/formextra.js';
import { appUrl, sendEmail, sendTemplate } from '@/lib/mail.js';
import { runMailTest } from '@/lib/mailtest.js';
import { bulkIds, bulkSet, plural } from '@/lib/bulkedit.js';
import { seedStandardPlan, TASK_STATUS, isFinished } from '@/lib/plan.js';
import { formatFields, uniqueSlug } from '@/lib/eventfields.js';
import { applyTemplate, cleanSettings, writeChecklist } from '@/lib/templates.js';
import { EXCEL_TEMPLATE } from '@/lib/builtin-templates.js';
import { PERMISSIONS, SYSTEM_ROLES, LOCKED_ROLES, SUPER_ONLY, VISIBLE_ROLES, FLEXIBLE_ROLES } from '@/lib/catalog.js';
import { KINDS, FEATURE_KEYS, presetFor, writeFeatures, kindOtherFrom } from '@/lib/features.js';

// Every export in this file is callable from the browser, so each one checks its own permission.

const VISIBILITY = ['hidden', 'names', 'names_company'];
const EVENT_STATUS = ['draft', 'open', 'closed', 'archived'];
const REG_STATUS = ['pending', 'confirmed', 'waitlisted', 'cancelled', 'attended', 'rejected'];
const TABS = ['registrations', 'guests', 'hosts', 'contacts', 'polls', 'feedback', 'plan', 'checklist', 'email', 'setup', 'itinerary', 'travel', 'hotel', 'cab', 'budget', 'documents'];

async function eventById(id) {
  if (!isUuid(id)) redirect('/forbidden');
  const e = await db.one('select id, slug, title from events where id = $1', [id]);
  if (!e) redirect('/forbidden');
  return e;
}

// Where to go after an event action: the same tab the form was on.
function back(e, formData, params = {}) {
  const tab = str(formData, 'tab');
  return url(`/admin/events/${e.slug}${TABS.includes(tab) ? `/${tab}` : ''}`, params);
}

const optNum = (v) => (v === '' || v == null ? null : Number.isFinite(Number(v)) ? Math.max(0, Math.floor(Number(v))) : null);

/* ---------- Clients: which client a new event or team member belongs to ---------- */

// The client chosen on the form. With none chosen: an admin who works for one client uses it, and a Super Admin (or an Admin of the Default
// client, who sees every client) uses the Default client. An admin with several clients must choose. Anyone may only pick a client they
// work for (a Super Admin or an Admin of the Default client: any active one).
async function resolveClient(actor, formData, backTo) {
  const asked = str(formData, 'client_id');
  if (asked && !isUuid(asked)) redirect(url(backTo, { error: 'Please choose a client.' }));
  let id = asked || (await onlyClientOf(actor.id));
  if (!id && (await seesAllClients(actor.id))) {
    const def = await db.one('select id from clients where is_default and status = $1', ['active']);
    id = def ? def.id : null;
  }
  if (!id) redirect(url(backTo, { error: 'Please choose the client.' }));
  if (!(await canUseClient(actor.id, id))) redirect(url(backTo, { error: 'Please choose one of your clients.' }));
  return String(id).toLowerCase();
}

// The client a role is given inside. An event role belongs to the event's client; an organisation-wide role (Photographer, Admin)
// belongs to the client chosen on the form. The Super Admin role belongs to no client.
async function clientForRole(actor, role, evId, formData, backTo) {
  if (role.key === 'super_admin') return null;
  if (evId) {
    const ev = await db.one('select client_id from events where id = $1', [evId]);
    const cid = ev ? String(ev.client_id).toLowerCase() : null;
    if (!cid || !(await canUseClient(actor.id, cid))) redirect(url(backTo, { error: 'That event was not found.' }));
    const asked = str(formData, 'client_id');
    if (asked && asked.toLowerCase() !== cid) redirect(url(backTo, { error: 'That event belongs to a different client.' }));
    return cid;
  }
  return resolveClient(actor, formData, backTo);
}

const NOT_YOURS = 'That email address cannot be added here. If the person should work for your client, ask your Super Admin.';

/* ---------- Events ---------- */

export async function createEvent(formData) {
  const user = await guard('event.create');
  const title = str(formData, 'title');
  if (!title) redirect(url('/admin/events', { error: 'Please enter an event title.' }));
  const clientId = await resolveClient(user, formData, '/admin/events');
  const org = await getOrg();
  const slug = await uniqueSlug(db, org.id, title, slugify);
  const kind = KINDS.some((k) => k.key === str(formData, 'kind')) ? str(formData, 'kind') : 'mice';
  const kindOther = kindOtherFrom(formData, kind);
  if (kind === 'other' && !kindOther) redirect(url('/admin/events', { error: 'Please describe the type of event (for example, a wedding or a product launch).' }));
  const where = formatFields(formData);
  if (where.error) redirect(url('/admin/events', { error: where.error }));
  let template = null;
  const templateId = str(formData, 'template_id');
  if (templateId) {
    if (!isUuid(templateId)) redirect(url('/admin/events', { error: 'That template was not found.' }));
    const row = await db.one('select settings from event_templates where id = $1 and org_id = $2 and (client_id is null or client_id = $3)', [templateId, org.id, clientId]);
    if (!row) redirect(url('/admin/events', { error: 'That template was not found.' }));
    template = cleanSettings(row.settings);
  }
  const startsAt = fromInput(str(formData, 'starts_at'));
  const kindDef = KINDS.find((k) => k.key === kind);
  // No end time typed: a one-day event ends a few hours after it starts; a multi-day event ends at 18:00 IST on its last day.
  let endsAt = fromInput(str(formData, 'ends_at'));
  if (startsAt && !endsAt) {
    const start = new Date(startsAt);
    if (kindDef.days === 'one') endsAt = new Date(start.getTime() + kindDef.hours * 3600e3).toISOString();
    else {
      const days = Math.min(30, Math.max(1, Math.floor(Number(str(formData, 'days'))) || kindDef.defaultDays));
      const IST = 330 * 60e3;
      const last = new Date(start.getTime() + IST + (days - 1) * 86400e3);
      last.setUTCHours(18, 0, 0, 0);
      endsAt = new Date(Math.max(last.getTime() - IST, start.getTime() + 3600e3)).toISOString();
    }
  }
  if (startsAt && endsAt && new Date(endsAt) < new Date(startsAt)) redirect(url('/admin/events', { error: 'The event cannot end before it starts. Please check the end date.' }));
  // The modules ticked on the form (the recommended ones start ticked); with none sent, use the recommended set for the type.
  const sent = formData.get('modules_sent') === '1';
  const chosen = sent ? FEATURE_KEYS.filter((k) => formData.get(`f_${k}`) === 'on') : presetFor(kind);
  const id = await db.tx(async (t) => {
    const row = await t.one(
      `insert into events (org_id, slug, title, description, venue, format, online_url, starts_at, ends_at, status, capacity, kind, kind_other, agenda, approval_required, client_id, created_by)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,'draft',$10,$11,$12,$13,true,$14,$15) returning id`,
      [org.id, slug, title, str(formData, 'description'), where.venue, where.format, where.online_url, startsAt, endsAt, optNum(str(formData, 'capacity')), kind, kindOther, String(formData.get('agenda') ?? '').replace(/\r\n/g, '\n').trim().slice(0, 6000), clientId, user.id]
    );
    await saveVenues(t, row.id, where.venues);
    if (template) await applyTemplate(t, row.id, { ...template, features: template.features }, startsAt);
    else {
      await seedStandardPlan(t, row.id);
      await writeFeatures(t, row.id, chosen);
    }
    await audit(t, user.id, 'event.created', 'event', row.id, { slug, format: where.format, template: templateId || null, client_id: clientId });
    return row.id;
  });
  redirect(url(`/admin/events/${slug}/setup`, { notice: template ? 'Event created as a draft from your template.' : 'Event created as a draft. The modules you ticked are on; switch any of them on or off below.' }));
}

// Duplicate an event: its details, its setup (features) and its plan and checklist are copied into a new draft.
// Everything else (guests, registrations, hosts, contacts, polls, feedback, itinerary, hotel, budget, documents, emails) starts empty.
// Tasks start again as pending, so the copy begins with a clean checklist.
export async function duplicateEvent(formData) {
  const src = await eventById(str(formData, 'event_id'));
  const user = await guard('event.edit', src.id);
  if (!(await can(user.id, 'event.create'))) redirect('/forbidden');
  const title = str(formData, 'title').slice(0, 200);
  if (!title) redirect(back(src, formData, { error: 'Please give the new event a title.' }));
  const org = await getOrg();
  const slug = await uniqueSlug(db, org.id, title, slugify);
  const id = await db.tx(async (t) => {
    const row = await t.one(
      `insert into events (org_id, slug, title, description, venue, timezone, format, online_url, starts_at, ends_at, status, guest_list_visibility, capacity, kind, kind_other, approval_required, google_review_url, agenda, cover_url, client_id, created_by)
       select org_id, $2, $3, description, venue, timezone, format, online_url, starts_at, ends_at, 'draft', guest_list_visibility, capacity, kind, kind_other, true, google_review_url, agenda, cover_url, client_id, $4
       from events where id = $1 returning id`,
      [src.id, slug, title, user.id]
    );
    await t.query('insert into event_features (event_id, feature_key, enabled) select $2, feature_key, enabled from event_features where event_id = $1', [src.id, row.id]);
    await copyVenues(t, src.id, row.id);
    await copySections(t, src.id, row.id);
    await copyPageContent(t, src.id, row.id);
    // The registration form and the hero picture come along (an uploaded picture is copied, so the new event does not depend on this one).
    await t.query(
      `insert into event_form_fields (event_id, field_key, builtin, label, kind, options, help, required, enabled, width, position)
       select $2, field_key, builtin, label, kind, options, help, required, enabled, width, position from event_form_fields where event_id = $1`,
      [src.id, row.id]
    );
    await t.query(
      `insert into event_form_settings (event_id, accept_on, accept_text, accept_url, button_text)
       select $2, accept_on, accept_text, accept_url, button_text from event_form_settings where event_id = $1`,
      [src.id, row.id]
    );
    const hero = await t.one('select mime, data, width, height from event_cover_images where event_id = $1', [src.id]);
    if (hero) {
      await t.query('insert into event_cover_images (event_id, mime, data, width, height) values ($1,$2,$3,$4,$5)', [row.id, hero.mime, hero.data, hero.width, hero.height]);
      await t.query('update events set cover_url = $2 where id = $1', [row.id, `/e/${slug}/cover?v=${Date.now()}`]);
    }
    const stages = await t.rows('select id, name, description, due_on, position, priority, source from event_stages where event_id = $1 order by position, created_at', [src.id]);
    let tasks = 0;
    for (const st of stages) {
      const ns = await t.one(
        'insert into event_stages (event_id, name, description, due_on, position, priority, source) values ($1,$2,$3,$4,$5,$6,$7) returning id',
        [row.id, st.name, st.description, st.due_on, st.position, st.priority, st.source]
      );
      await t.query(
        `insert into event_tasks (stage_id, event_id, title, assignee_id, due_on, position, depends_on, grp, owner, module, status, done)
         select $3, $2, title, assignee_id, due_on, position, depends_on, grp, owner, module, 'pending', false from event_tasks where stage_id = $1 order by position, created_at`,
        [st.id, row.id, ns.id]
      );
    }
    tasks = (await t.one('select count(*)::int as n from event_tasks where event_id = $1', [row.id])).n;
    await audit(t, user.id, 'event.duplicated', 'event', row.id, { from: src.slug, slug, stages: stages.length, tasks });
    return row.id;
  });
  redirect(url(`/admin/events/${slug}`, { notice: 'Event duplicated as a draft. Its details, setup, plan and checklist were copied; everything else is empty. Check the dates and the title.' }));
}

export async function deleteTemplate(formData) {
  const user = await guard('event.create');
  const id = str(formData, 'id');
  const org = await getOrg();
  if (isUuid(id)) {
    // An admin may only delete their own client's templates; the shared ones (no client) are the Super Admin's.
    const gone = await db.one(
      'delete from event_templates where id = $1 and org_id = $2 and ($3::uuid[] is null or client_id = any($3::uuid[])) returning name',
      [id, org.id, await clientFilter(user.id)]
    );
    if (gone) await audit(db, user.id, 'template.deleted', 'event_template', id, { name: gone.name });
  }
  redirect(url('/admin/events', { notice: 'Template deleted. Events made from it are not affected.' }));
}

export async function updateEvent(formData) {
  const e = await eventById(str(formData, 'event_id'));
  const user = await guard('event.edit', e.id);
  const title = str(formData, 'title');
  const status = str(formData, 'status');
  const visibility = str(formData, 'guest_list_visibility');
  if (!title || !EVENT_STATUS.includes(status) || !VISIBILITY.includes(visibility)) {
    redirect(back(e, formData, { error: 'Please check the event details.' }));
  }
  const where = formatFields(formData);
  if (where.error) redirect(back(e, formData, { error: where.error }));
  const startsAt = fromInput(str(formData, 'starts_at'));
  const endsAt = fromInput(str(formData, 'ends_at'));
  if (startsAt && endsAt && new Date(endsAt) < new Date(startsAt)) redirect(back(e, formData, { error: 'The event cannot end before it starts. Please check the end date.' }));
  // The hero picture is changed on the Details tab, under "Public page".
  await db.tx(async (t) => {
    await saveVenues(t, e.id, where.venues);
    await t.query(
      `update events set title=$2, description=$3, venue=$4, format=$5, online_url=$6, starts_at=$7, ends_at=$8, status=$9, guest_list_visibility=$10, capacity=$11, agenda=$12, show_places=$13 where id=$1`,
      [e.id, title, str(formData, 'description'), where.venue, where.format, where.online_url, startsAt, endsAt, status, visibility, optNum(str(formData, 'capacity')), String(formData.get('agenda') ?? '').replace(/\r\n/g, '\n').trim().slice(0, 6000), formData.get('show_places') === 'on']
    );
  });
  await extendGuestAccess(await db.one('select id, starts_at, ends_at from events where id = $1', [e.id]));
  await audit(db, user.id, 'event.updated', 'event', e.id, { status, visibility, format: where.format });
  redirect(back(e, formData, { notice: 'Event saved.' }));
}

// "Delete event" moves the event to the Bin. It disappears for the team and for guests, and can be restored for the number of days set on the Platform page (see lib/bin.js).
export async function deleteEvent(formData) {
  const e = await eventById(str(formData, 'event_id'));
  const user = await guard('event.edit', e.id);
  await db.query('update events set deleted_at = now() where id = $1 and deleted_at is null', [e.id]);
  await audit(db, user.id, 'event.deleted', 'event', e.id, { slug: e.slug, title: e.title, to: 'bin' });
  redirect(url('/admin/events', { notice: `${e.title} was moved to the Bin. You can restore it from the Bin for ${await binDays()} days.` }));
}

// Puts an event from the Bin back, as it was.
export async function restoreEvent(formData) {
  const e = await eventById(str(formData, 'event_id'));
  const user = await guard('event.edit', e.id);
  const row = await db.one('update events set deleted_at = null where id = $1 and deleted_at is not null returning id', [e.id]);
  if (!row) redirect(url('/admin/events', { status: 'bin', error: 'That event is not in the Bin.' }));
  await audit(db, user.id, 'event.restored', 'event', e.id, { slug: e.slug, title: e.title });
  redirect(url('/admin/events', { notice: `${e.title} was restored.` }));
}

// Removes an event that is in the Bin for good, now, instead of waiting for the Bin days to pass. It cannot be undone.
export async function deleteEventForever(formData) {
  const e = await eventById(str(formData, 'event_id'));
  const user = await guard('event.edit', e.id);
  const row = await db.one('delete from events where id = $1 and deleted_at is not null returning id', [e.id]);
  if (!row) redirect(url('/admin/events', { status: 'bin', error: 'Only an event in the Bin can be removed for good.' }));
  await audit(db, user.id, 'event.purged', 'event', e.id, { slug: e.slug, title: e.title, reason: 'removed from the Bin by hand' });
  redirect(url('/admin/events', { status: 'bin', notice: `${e.title} was removed for good.` }));
}

/* ---------- Contacts ---------- */

// A contact can serve one guest group; empty means everyone.
async function contactGroup(eventId, groupId) {
  if (!isUuid(groupId)) return null;
  const g = await db.one('select id from event_groups where id = $1 and event_id = $2', [groupId, eventId]);
  return g ? g.id : null;
}

export async function addContact(formData) {
  const e = await eventById(str(formData, 'event_id'));
  await guard('contact.manage', e.id);
  const name = str(formData, 'name');
  if (!name) redirect(back(e, formData, { error: 'Please enter a name for the contact.' }));
  const grp = await contactGroup(e.id, str(formData, 'group_id'));
  await db.query(
    `insert into event_contacts (event_id, name, role_title, phone, email, whatsapp, is_escalation, group_id, category, show_public, position)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,(select coalesce(max(position),0)+1 from event_contacts where event_id=$1))`,
    [e.id, name, str(formData, 'role_title'), str(formData, 'phone'), str(formData, 'email'), str(formData, 'whatsapp'), formData.get('is_escalation') === 'on', grp, str(formData, 'category').slice(0, 60), formData.get('show_public') === 'on']
  );
  redirect(back(e, formData, { notice: 'Contact added.' }));
}

export async function updateContact(formData) {
  const e = await eventById(str(formData, 'event_id'));
  await guard('contact.manage', e.id);
  const id = str(formData, 'id');
  const name = str(formData, 'name');
  if (!isUuid(id) || !name) redirect(back(e, formData, { error: 'A contact needs a name.' }));
  const grp = await contactGroup(e.id, str(formData, 'group_id'));
  await db.query(`update event_contacts set name=$3, role_title=$4, phone=$5, email=$6, whatsapp=$7, is_escalation=$8, group_id=$9, category=$10, show_public=$11 where id=$1 and event_id=$2`, [
    id, e.id, name, str(formData, 'role_title'), str(formData, 'phone'), str(formData, 'email'), str(formData, 'whatsapp'), formData.get('is_escalation') === 'on', grp,
    str(formData, 'category').slice(0, 60), formData.get('show_public') === 'on',
  ]);
  redirect(back(e, formData, { notice: 'Contact saved.' }));
}

// Bulk edit on the Contacts tab: the ticked contacts all get the chosen group, category, public-page switch or escalation setting.
// A box left on "No change" (or empty) leaves that field alone.
export async function bulkUpdateContacts(formData) {
  const e = await eventById(str(formData, 'event_id'));
  const actor = await guard('contact.manage', e.id);
  const ids = bulkIds(formData);
  if (!ids.length) redirect(back(e, formData, { error: 'Tick at least one contact first.' }));
  const changes = [];
  const grpRaw = str(formData, 'group_id');
  if (grpRaw === '__everyone') changes.push(['group_id', null]);
  else if (grpRaw) {
    const grp = await contactGroup(e.id, grpRaw);
    if (!grp) redirect(back(e, formData, { error: 'That group is not part of this event.' }));
    changes.push(['group_id', grp]);
  }
  const cat = str(formData, 'category').slice(0, 60);
  if (formData.get('clear_category') === 'on') changes.push(['category', '']);
  else if (cat) changes.push(['category', cat]);
  const pub = str(formData, 'show_public');
  if (pub === 'on' || pub === 'off') changes.push(['show_public', pub === 'on']);
  const esc = str(formData, 'is_escalation');
  if (esc === 'yes' || esc === 'no') changes.push(['is_escalation', esc === 'yes']);
  if (!changes.length) redirect(back(e, formData, { error: 'Choose what to change for the ticked contacts.' }));
  const n = await bulkSet('event_contacts', e.id, ids, changes);
  await audit(db, actor.id, 'contact.bulk_updated', 'event', e.id, { count: n, fields: changes.map(([c]) => c) });
  redirect(back(e, formData, { notice: `${plural(n, 'contact')} updated.` }));
}

export async function deleteContact(formData) {
  const e = await eventById(str(formData, 'event_id'));
  await guard('contact.manage', e.id);
  if (isUuid(str(formData, 'id'))) await db.query('delete from event_contacts where id=$1 and event_id=$2', [str(formData, 'id'), e.id]);
  redirect(back(e, formData, { notice: 'Contact removed.' }));
}

/* ---------- Guests ---------- */

const GUEST_STATUS = ['invited', 'confirmed', 'attended', 'not_attended'];
const guestExtras = (formData) => [
  str(formData, 'designation').slice(0, 80),
  str(formData, 'invited_by').slice(0, 80),
  str(formData, 'side') === 'host' ? 'host' : 'guest',
  formData.get('needs_cab') === 'on',
  str(formData, 'absence_reason').slice(0, 200),
];

// Food preference ('veg' or 'nonveg', blank when not set) and allergy or food notes, as typed on the guest forms.
const dietOf = (f) => (['veg', 'nonveg'].includes(str(f, 'diet')) ? str(f, 'diet') : '');
const foodNotesOf = (f) => String(f.get('food_notes') ?? '').replace(/\r\n/g, '\n').trim().slice(0, 1000);
// While Meals is off the food boxes are not on the form: an edit then leaves the saved food answers alone (null = keep).
const dietKeep = (f) => (f.has('diet') ? dietOf(f) : null);
const notesKeep = (f) => (f.has('food_notes') ? foodNotesOf(f) : null);

export async function addGuest(formData) {
  const e = await eventById(str(formData, 'event_id'));
  const actor = await guard('guest.manage', e.id);
  const name = str(formData, 'full_name');
  const email = str(formData, 'email').toLowerCase();
  if (!name) redirect(back(e, formData, { error: 'Please enter the guest name.' }));
  if (email && !isEmail(email)) redirect(back(e, formData, { error: 'That guest email does not look right.' }));
  const ex = readExtra(await extraQuestions(e.id), formData);
  const status = GUEST_STATUS.includes(str(formData, 'status')) ? str(formData, 'status') : 'invited';
  // A password typed (or made with Random) on the form is used for the new login. Checked before anything is saved, like on the registration form.
  const wantLogin = formData.get('create_login') === 'on' && !!email && status !== 'not_attended';
  const typed = wantLogin && formData.get('password') ? String(formData.get('password')) : '';
  if (typed) {
    if (!(await can(actor.id, 'registration.resend_login', e.id))) redirect(back(e, formData, { error: 'You do not have permission to set a login password.' }));
    if (typed.length < 8) redirect(back(e, formData, { error: 'The password must be at least 8 characters.' }));
  }
  await db.query(
    `insert into guests (event_id, full_name, company, email, phone, status, designation, invited_by, side, needs_cab, absence_reason, diet, food_notes, answers)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb)`,
    [e.id, name, str(formData, 'company'), email, str(formData, 'phone').slice(0, 40), status, ...guestExtras(formData), dietOf(formData), foodNotesOf(formData), JSON.stringify(ex.set)]
  );
  // With "Create an attendee login" ticked (the default on the form) the person also gets an attendee account and a confirmed
  // registration for this event, so they have a dashboard and the Email tab reaches them. No email is sent from here.
  let more = '';
  if (wantLogin) {
    if (!(await can(actor.id, 'registration.manage', e.id))) {
      more = ' No login was made, because you do not have permission to register people.';
    } else {
      let made = null;
      try {
        made = await createGuestLogin(await db.one('select * from events where id = $1', [e.id]), { full_name: name, email, phone: str(formData, 'phone').slice(0, 40), company: str(formData, 'company'), designation: str(formData, 'designation').slice(0, 80), status }, actor.id, typed);
      } catch (err) {
        made = { error: 'something went wrong' };
      }
      more = made.error ? ` The login could not be made (${made.error}). Use "Create logins" on this tab to try again.`
        : made.already ? ' They already have a login for this event.'
        : made.typed ? ' An attendee login was created with the password you set (shown in the Password column). Nothing was emailed.'
        : made.kept ? ' An attendee login was created. They already had an account, so their password was not changed. Nothing was emailed.'
        : ' An attendee login was created. Nothing was emailed: send their login from the Email tab when you are ready.';
    }
  }
  redirect(back(e, formData, { notice: `Guest added.${more}` }));
}

// Makes a login and a confirmed registration for every guest or host on the list who has an email but none yet (imported or added
// before logins were made automatic). Does one batch per click; press again for the rest. Nothing is emailed.
export async function createGuestLogins(formData) {
  const e = await eventById(str(formData, 'event_id'));
  const actor = await guard('guest.manage', e.id);
  if (!(await can(actor.id, 'registration.manage', e.id))) redirect(back(e, formData, { error: 'You do not have permission to register people.' }));
  const side = ['guest', 'host'].includes(str(formData, 'side')) ? str(formData, 'side') : '';
  const event = await db.one('select * from events where id = $1', [e.id]);
  const r = await createLoginsFor(event, actor.id, side);
  const parts = [];
  if (r.made) parts.push(`${r.made} ${r.made === 1 ? 'login' : 'logins'} created`);
  if (r.already) parts.push(`${r.already} already had one`);
  if (r.left) parts.push(`${r.left} more still to do: press the button again`);
  if (r.failed) redirect(back(e, formData, { error: `${r.failed} could not be made (${r.firstError}).${parts.length ? ` ${parts.join(', ')}.` : ''}` }));
  redirect(back(e, formData, { notice: parts.length ? `${parts.join(', ')}. Nothing was emailed.` : 'Everyone on this list with an email already has a login.' }));
}
export async function updateGuest(formData) {
  const e = await eventById(str(formData, 'event_id'));
  const actor = await guard('guest.manage', e.id);
  const id = str(formData, 'id');
  const name = str(formData, 'full_name');
  const email = str(formData, 'email').toLowerCase();
  const status = str(formData, 'status');
  if (!isUuid(id) || !name) redirect(back(e, formData, { error: 'A guest needs a name.' }));
  if (email && !isEmail(email)) redirect(back(e, formData, { error: 'That guest email does not look right.' }));
  if (!GUEST_STATUS.includes(status)) redirect(back(e, formData, { error: 'Invalid guest status.' }));
  // Login options in the row's edit window: tick "Create an attendee login", and/or type a password for it (typing one also makes the login).
  const typedPw = formData.get('new_password') ? String(formData.get('new_password')) : '';
  const makeLogin = formData.get('create_login') === 'on' || !!typedPw;
  if (makeLogin) {
    if (!email) redirect(back(e, formData, { error: 'A login needs an email address.' }));
    if (!(await can(actor.id, 'registration.manage', e.id))) redirect(back(e, formData, { error: 'You do not have permission to register people.' }));
    if (typedPw && !(await can(actor.id, 'registration.resend_login', e.id))) redirect(back(e, formData, { error: 'You do not have permission to set a login password.' }));
    if (typedPw && typedPw.length < 8) redirect(back(e, formData, { error: 'The password must be at least 8 characters.' }));
  }
  const ex = readExtra(await extraQuestions(e.id), formData);
  await db.query(
    `update guests set full_name=$3, company=$4, email=$5, phone=$7, status=$6, designation=$8, invited_by=$9, side=$10, needs_cab=$11, absence_reason=$12, diet=coalesce($13, diet), food_notes=coalesce($14, food_notes),
            answers = ${MERGE_ANSWERS('answers', '$15', '$16')} where id=$1 and event_id=$2`,
    [id, e.id, name, str(formData, 'company'), email, status, str(formData, 'phone').slice(0, 40), ...guestExtras(formData), dietKeep(formData), notesKeep(formData), JSON.stringify(ex.clear), JSON.stringify(ex.set)]
  );
  let more = '';
  if (makeLogin) {
    const event = await db.one('select * from events where id = $1', [e.id]);
    const reg = await db.one('select r.user_id, r.status from registrations r join users u on u.id = r.user_id where r.event_id = $1 and lower(u.email) = $2', [e.id, email]);
    if (!reg) {
      let made;
      try {
        made = await createGuestLogin(event, { full_name: name, email, phone: str(formData, 'phone').slice(0, 40), company: str(formData, 'company'), designation: str(formData, 'designation').slice(0, 80), status }, actor.id, typedPw);
      } catch (err) {
        made = { error: 'something went wrong' };
      }
      more = made.error ? ` The login could not be made (${made.error}).`
        : made.already ? ' They already have a login for this event.'
        : made.typed ? ' An attendee login was created with the password you set.'
        : made.kept ? ' An attendee login was created. They already had an account, so their password was not changed.'
        : ' An attendee login was created. Nothing was emailed.';
    } else if (!typedPw) {
      more = ' They already have a login for this event.';
    } else if (!(await isGuestOnly(reg.user_id))) {
      more = ' Their password was not changed: they are part of the team, so it is managed from the Users page.';
    } else if (!['confirmed', 'attended'].includes(reg.status)) {
      more = ` Their password was not set: their registration is ${reg.status}, and a login is issued when it is confirmed.`;
    } else {
      await issueGuestAccess(event, reg.user_id, { password: typedPw });
      more = ' Password set. It is shown in the Password column.';
    }
  }
  redirect(back(e, formData, { notice: `Guest saved.${more}` }));
}
// Pickup and drop details for the cab list.
export async function updateCabDetails(formData) {
  const e = await eventById(str(formData, 'event_id'));
  await guard('guest.manage', e.id);
  const id = str(formData, 'id');
  if (!isUuid(id)) redirect(back(e, formData, { error: 'Guest not found.' }));
  await db.query('update guests set pickup_address=$3, drop_address=$4, cab_remarks=$5 where id=$1 and event_id=$2', [
    id, e.id, str(formData, 'pickup_address').slice(0, 300), str(formData, 'drop_address').slice(0, 300), str(formData, 'cab_remarks').slice(0, 300),
  ]);
  redirect(back(e, formData, { notice: 'Cab details saved.' }));
}
// Bulk edit on the Guests and Hosts tabs: the ticked people all get the chosen status, company, designation, invited by, cab, food or type.
// A box left on "No change" (or empty) leaves that field alone.
export async function bulkUpdateGuests(formData) {
  const e = await eventById(str(formData, 'event_id'));
  const actor = await guard('guest.manage', e.id);
  const ids = bulkIds(formData);
  if (!ids.length) redirect(back(e, formData, { error: 'Tick at least one person first.' }));
  const changes = [];
  const status = str(formData, 'status');
  if (status) {
    if (!GUEST_STATUS.includes(status)) redirect(back(e, formData, { error: 'Invalid guest status.' }));
    changes.push(['status', status]);
  }
  for (const [field, max] of [['company', 120], ['designation', 80], ['invited_by', 80]]) {
    const v = str(formData, field).slice(0, max);
    if (v) changes.push([field, v]);
  }
  const cab = str(formData, 'needs_cab');
  if (cab === 'yes' || cab === 'no') changes.push(['needs_cab', cab === 'yes']);
  const diet = str(formData, 'diet');
  if (diet === 'veg' || diet === 'nonveg') changes.push(['diet', diet]);
  else if (diet === 'clear') changes.push(['diet', '']);
  const side = str(formData, 'side');
  if (side === 'guest' || side === 'host') changes.push(['side', side]);
  if (!changes.length) redirect(back(e, formData, { error: 'Choose what to change for the ticked people.' }));
  const n = await bulkSet('guests', e.id, ids, changes);
  await audit(db, actor.id, 'guest.bulk_updated', 'event', e.id, { count: n, fields: changes.map(([c]) => c) });
  redirect(back(e, formData, { notice: `${plural(n, 'person', 'people')} updated.` }));
}
export async function deleteGuest(formData) {
  const e = await eventById(str(formData, 'event_id'));
  await guard('guest.manage', e.id);
  if (isUuid(str(formData, 'id'))) await db.query('delete from guests where id=$1 and event_id=$2', [str(formData, 'id'), e.id]);
  redirect(back(e, formData, { notice: 'Guest removed.' }));
}

/* ---------- Registrations ---------- */

export async function addRegistration(formData) {
  const e = await eventById(str(formData, 'event_id'));
  const actor = await guard('registration.manage', e.id);
  const event = await db.one('select * from events where id = $1', [e.id]);
  const status = REG_STATUS.includes(str(formData, 'status')) ? str(formData, 'status') : 'confirmed';
  // A password typed by the team (or made with the Random button). Left empty, the guest gets an emailed temporary login.
  const typed = formData.get('password') ? String(formData.get('password')) : '';
  const emailIt = formData.get('email_login') === 'on' && !!typed && status === 'confirmed';
  if (typed) {
    if (!(await can(actor.id, 'registration.resend_login', e.id))) redirect(back(e, formData, { error: 'You do not have permission to set a login password.' }));
    if (typed.length < 8) redirect(back(e, formData, { error: 'The password must be at least 8 characters.' }));
  }
  const r = await registerAttendee({
    event,
    email: str(formData, 'email'),
    fullName: str(formData, 'full_name'),
    phone: str(formData, 'phone'),
    company: str(formData, 'company'),
    jobTitle: str(formData, 'job_title'),
    status,
    actorId: actor.id,
    chosenPassword: typed,
    silent: emailIt, // the login email below replaces the usual "you are registered" one
    answers: readExtra(await extraQuestions(e.id), formData).set,
  });
  if (r.error) redirect(back(e, formData, { error: r.error }));
  let sent = false;
  if (r.isNew && typed) {
    // The password the team typed is kept (encrypted) so the Password column and the guest board can show it.
    const made = await db.one('select id from users where lower(email) = $1', [str(formData, 'email').toLowerCase()]);
    if (made) {
      await issueGuestAccess(event, made.id, { password: typed });
      if (emailIt) sent = await sendGuestLogin(event, made.id);
    }
  }
  redirect(back(e, formData, { notice: r.isNew ? (typed ? `Registration added. The password you set is active and shown in the Password column.${sent ? ' It was emailed to them.' : ''}` : 'Registration added. A temporary login was emailed.') : 'Registration added. They already had an account, so we told them to log in.' }));
}

// Edit a registration row: the person's contact details and the registration status.
export async function updateRegistration(formData) {
  const e = await eventById(str(formData, 'event_id'));
  const actor = await guard('registration.manage', e.id);
  const id = str(formData, 'id');
  const status = str(formData, 'status');
  const name = str(formData, 'full_name');
  if (!isUuid(id) || !REG_STATUS.includes(status) || !name) redirect(back(e, formData, { error: 'Please check the registration details.' }));
  const reg = await db.one('select user_id, status from registrations where id=$1 and event_id=$2', [id, e.id]);
  if (!reg) redirect(back(e, formData, { error: 'Registration not found.' }));
  // Choosing "confirmed" for a pending, waitlisted or rejected person accepts them: same as the old tick button (access email with the invite).
  const accepting = status === 'confirmed' && ['pending', 'waitlisted', 'rejected'].includes(reg.status) && (await can(actor.id, 'registration.approve', e.id));
  const rejecting = status === 'rejected' && ['pending', 'waitlisted', 'confirmed'].includes(reg.status) && (await can(actor.id, 'registration.approve', e.id));
  // Login password options in the edit window: type a password, or make a random one, and optionally email the login.
  const typedPw = formData.get('new_password') ? String(formData.get('new_password')) : '';
  const randomPw = !typedPw && formData.get('random_password') === 'on';
  const emailPw = formData.get('email_login') === 'on';
  if (typedPw || randomPw || emailPw) {
    if (!(await can(actor.id, 'registration.resend_login', e.id))) redirect(back(e, formData, { error: 'You do not have permission to change or send logins.' }));
    if (!(await isGuestOnly(reg.user_id))) redirect(back(e, formData, { error: 'This person is part of the team. Their password is managed from the Users page.' }));
    if (typedPw && typedPw.length < 8) redirect(back(e, formData, { error: 'The password must be at least 8 characters.' }));
  }
  const ex = readExtra(await extraQuestions(e.id), formData); // looked up before the transaction opens
  await db.tx(async (t) => {
    if (accepting || rejecting) await t.query('update registrations set decided_by = $2, decided_at = now() where id = $1', [id, actor.id]);
    await t.query(
      `update registrations set status=$2, checked_in_at = case when $2 = 'attended' then coalesce(checked_in_at, now()) else null end where id=$1`,
      [id, status]
    );
    await t.query(`update registrations set answers = ${MERGE_ANSWERS('answers', '$2', '$3')} where id = $1`, [id, JSON.stringify(ex.clear), JSON.stringify(ex.set)]);
    await t.query(`update users set full_name=$2, company=$3, phone=$4, job_title=$5, updated_at=now() where id=$1`, [
      reg.user_id, name, str(formData, 'company'), str(formData, 'phone'), str(formData, 'job_title'),
    ]);
    // Guest group (only when the form has the field, so older forms keep working).
    if (formData.has('group_id')) {
      const g = str(formData, 'group_id');
      const grp = isUuid(g) ? await t.one('select id from event_groups where id = $1 and event_id = $2', [g, e.id]) : null;
      await t.query('update registrations set group_id = $2 where id = $1', [id, grp ? grp.id : null]);
    }
    await syncGuestFromRegistration(t, id);
    await audit(t, actor.id, 'registration.updated', 'registration', id, { status });
  });
  // The new password goes in before any acceptance email, so that email carries it.
  let pwNote = '';
  if (typedPw || randomPw || emailPw) {
    const fullEvent = await db.one('select * from events where id = $1', [e.id]);
    if (typedPw || randomPw) {
      await issueGuestAccess(fullEvent, reg.user_id, typedPw ? { password: typedPw } : { reset: true });
      await audit(db, actor.id, 'registration.password_set', 'registration', id, { mode: typedPw ? 'typed' : 'random' });
      pwNote = typedPw ? ' Password set.' : ' A random password was made.';
    }
    if (emailPw && !accepting && !rejecting) {
      pwNote += (await sendGuestLogin(fullEvent, reg.user_id)) ? ' Login emailed.' : ' Nothing to email: they chose their own password. Make a random one to give them a new login.';
    }
    if (emailPw && accepting) pwNote += ' The access email carries the login.';
  }
  if (rejecting) {
    const fullEvent = await db.one('select * from events where id = $1', [e.id]);
    await sendRejection(fullEvent, reg.user_id);
    redirect(back(e, formData, { notice: `Rejected. They were told by email.${pwNote}` }));
  }
  if (accepting) {
    const fullEvent = await db.one('select * from events where id = $1', [e.id]);
    await sendAcceptance(fullEvent, reg.user_id);
    redirect(back(e, formData, { notice: `Accepted. They are on the Guests tab now, and the access email with a calendar invite was sent.${pwNote}` }));
  }
  redirect(back(e, formData, { notice: `${['confirmed', 'attended'].includes(status) ? 'Registration saved. They are on the Guests tab now.' : 'Registration saved.'}${pwNote}` }));
}

export async function removeRegistration(formData) {
  const e = await eventById(str(formData, 'event_id'));
  const actor = await guard('registration.manage', e.id);
  const id = str(formData, 'id');
  const reg = isUuid(id) ? await db.one('select user_id from registrations where id=$1 and event_id=$2', [id, e.id]) : null;
  if (reg) {
    await db.tx(async (t) => {
      await t.query('delete from registrations where id=$1', [id]);
      await t.query(
        `delete from memberships where user_id=$1 and event_id=$2 and role_id = (select id from roles where key='attendee')`,
        [reg.user_id, e.id]
      );
      await audit(t, actor.id, 'registration.removed', 'registration', id);
    });
  }
  redirect(back(e, formData, { notice: 'Registration removed.' }));
}

export async function resendLogin(formData) {
  const e = await eventById(str(formData, 'event_id'));
  const actor = await guard('registration.resend_login', e.id);
  const userId = str(formData, 'user_id');
  if (!isUuid(userId)) redirect(back(e, formData, { error: 'Invalid user.' }));
  // Only people registered for this event can be reached from here.
  const target = await db.one(
    `select u.id, u.email, u.full_name from users u join registrations r on r.user_id = u.id
      where u.id = $1 and r.event_id = $2 and u.status <> 'disabled'`,
    [userId, e.id]
  );
  if (!target) redirect(back(e, formData, { error: 'That person is not registered for this event.' }));
  await issueTemporaryLogin(target, 'login_reset');
  await audit(db, actor.id, 'user.login_resent', 'user', target.id, { by: 'admin', event: e.slug });
  redirect(back(e, formData, { notice: `A new temporary login was emailed to ${target.email}.` }));
}

// Guests tab: send a new temporary login to a guest who is selected for the event (confirmed or attended).
export async function resendGuestLogin(formData) {
  const e = await eventById(str(formData, 'event_id'));
  const actor = await guard('registration.resend_login', e.id);
  const id = str(formData, 'id');
  if (!isUuid(id)) redirect(back(e, formData, { error: 'Guest not found.' }));
  const target = await db.one(
    `select u.id, u.email, u.full_name from guests g
       join registrations r on r.id = g.registration_id and r.event_id = g.event_id
       join users u on u.id = r.user_id
      where g.id = $1 and g.event_id = $2 and g.status in ('confirmed','attended') and r.status in ('confirmed','attended') and u.status <> 'disabled'`,
    [id, e.id]
  );
  if (!target) redirect(back(e, formData, { error: 'Only guests who are selected for this event, and have a registration, can be emailed a login.' }));
  await issueTemporaryLogin(target, 'login_reset');
  await audit(db, actor.id, 'user.login_resent', 'user', target.id, { by: 'admin', event: e.slug, from: 'guests' });
  redirect(back(e, formData, { notice: `A new temporary login was emailed to ${target.email}.` }));
}

/* ---------- Polls ---------- */

async function pollEvent(pollId) {
  if (!isUuid(pollId)) redirect('/forbidden');
  const p = await db.one('select p.id, p.event_id from polls p where p.id = $1', [pollId]);
  if (!p) redirect('/forbidden');
  return { poll: p, event: await eventById(p.event_id) };
}

export async function createPoll(formData) {
  const e = await eventById(str(formData, 'event_id'));
  const user = await guard('poll.manage', e.id);
  const question = str(formData, 'question');
  const options = String(formData.get('options') ?? '').split('\n').map((s) => s.trim()).filter(Boolean).slice(0, 10);
  if (!question || options.length < 2) redirect(back(e, formData, { error: 'A poll needs a question and at least two options (one per line).' }));
  const pollId = await db.tx(async (t) => {
    const p = await t.one(`insert into polls (event_id, question, status) values ($1,$2,'draft') returning id`, [e.id, question]);
    for (let i = 0; i < options.length; i++) await t.query('insert into poll_options (poll_id, label, position) values ($1,$2,$3)', [p.id, options[i], i]);
    return p.id;
  });
  await audit(db, user.id, 'poll.created', 'poll', pollId);
  redirect(back(e, formData, { notice: 'Poll created as a draft. Open it when you are ready.' }));
}

export async function updatePoll(formData) {
  const { poll, event: e } = await pollEvent(str(formData, 'poll_id'));
  await guard('poll.manage', e.id);
  const question = str(formData, 'question');
  if (!question) redirect(back(e, formData, { error: 'A poll needs a question.' }));
  await db.query('update polls set question=$2 where id=$1', [poll.id, question]);
  redirect(back(e, formData, { notice: 'Poll saved.' }));
}

export async function deletePoll(formData) {
  const e = await eventById(str(formData, 'event_id'));
  const user = await guard('poll.manage', e.id);
  const id = str(formData, 'id');
  if (isUuid(id)) {
    await db.query('delete from polls where id=$1 and event_id=$2', [id, e.id]);
    await audit(db, user.id, 'poll.deleted', 'poll', id);
  }
  redirect(back(e, formData, { notice: 'Poll deleted.' }));
}

export async function updateOption(formData) {
  const { poll, event: e } = await pollEvent(str(formData, 'poll_id'));
  await guard('poll.manage', e.id);
  const id = str(formData, 'id');
  const label = str(formData, 'label');
  if (!isUuid(id) || !label) redirect(back(e, formData, { error: 'An option needs a label.' }));
  await db.query('update poll_options set label=$3 where id=$1 and poll_id=$2', [id, poll.id, label]);
  redirect(back(e, formData, { notice: 'Option saved.' }));
}

export async function addOption(formData) {
  const { poll, event: e } = await pollEvent(str(formData, 'poll_id'));
  await guard('poll.manage', e.id);
  const label = str(formData, 'label');
  if (!label) redirect(back(e, formData, { error: 'Please type the new option.' }));
  await db.query(
    `insert into poll_options (poll_id, label, position) values ($1,$2,(select coalesce(max(position),-1)+1 from poll_options where poll_id=$1))`,
    [poll.id, label]
  );
  redirect(back(e, formData, { notice: 'Option added.' }));
}

export async function deleteOption(formData) {
  const { poll, event: e } = await pollEvent(str(formData, 'poll_id'));
  await guard('poll.manage', e.id);
  const id = str(formData, 'id');
  if (!isUuid(id)) redirect(back(e, formData));
  const info = await db.one(
    `select (select count(*) from poll_options where poll_id=$1)::int as total, (select count(*) from poll_votes where option_id=$2)::int as votes`,
    [poll.id, id]
  );
  if (info.total <= 2) redirect(back(e, formData, { error: 'A poll needs at least two options.' }));
  if (info.votes > 0) redirect(back(e, formData, { error: 'That option already has votes. Rename it instead, or delete the whole poll.' }));
  await db.query('delete from poll_options where id=$1 and poll_id=$2', [id, poll.id]);
  redirect(back(e, formData, { notice: 'Option removed.' }));
}

/* ---------- Feedback ---------- */

export async function saveFeedbackForm(formData) {
  const e = await eventById(str(formData, 'event_id'));
  await guard('feedback.manage', e.id);
  const status = str(formData, 'status');
  if (!['draft', 'open', 'closed'].includes(status)) redirect(back(e, formData, { error: 'Invalid feedback status.' }));
  await db.query(
    `insert into feedback_forms (event_id, title, status) values ($1,$2,$3)
     on conflict (event_id) do update set title = excluded.title, status = excluded.status`,
    [e.id, str(formData, 'title') || 'Event feedback', status]
  );
  redirect(back(e, formData, { notice: 'Feedback form saved.' }));
}

export async function addFeedbackQuestion(formData) {
  const e = await eventById(str(formData, 'event_id'));
  await guard('feedback.manage', e.id);
  const prompt = str(formData, 'prompt');
  const kind = str(formData, 'kind');
  if (!prompt || !['rating', 'text'].includes(kind)) redirect(back(e, formData, { error: 'Please enter a question.' }));
  const form = await db.one(
    `insert into feedback_forms (event_id) values ($1) on conflict (event_id) do update set title = feedback_forms.title returning id`,
    [e.id]
  );
  await db.query(
    `insert into feedback_questions (form_id, prompt, kind, position) values ($1,$2,$3,(select coalesce(max(position),0)+1 from feedback_questions where form_id=$1))`,
    [form.id, prompt, kind]
  );
  redirect(back(e, formData, { notice: 'Question added.' }));
}

export async function updateFeedbackQuestion(formData) {
  const e = await eventById(str(formData, 'event_id'));
  await guard('feedback.manage', e.id);
  const id = str(formData, 'id');
  const prompt = str(formData, 'prompt');
  if (!isUuid(id) || !prompt) redirect(back(e, formData, { error: 'A question cannot be empty.' }));
  // The type (rating or text) is fixed once created, because answers already collected depend on it.
  await db.query(
    `update feedback_questions set prompt=$2, position=$3 where id=$1 and form_id in (select id from feedback_forms where event_id=$4)`,
    [id, prompt, optNum(str(formData, 'position')) ?? 0, e.id]
  );
  redirect(back(e, formData, { notice: 'Question saved.' }));
}

export async function deleteFeedbackQuestion(formData) {
  const e = await eventById(str(formData, 'event_id'));
  await guard('feedback.manage', e.id);
  const id = str(formData, 'id');
  if (isUuid(id)) {
    const n = await db.one('select count(*)::int as n from feedback_answers where question_id=$1', [id]);
    if (n.n > 0) redirect(back(e, formData, { error: 'People have already answered that question. Edit its wording instead of deleting it.' }));
    await db.query(`delete from feedback_questions where id=$1 and form_id in (select id from feedback_forms where event_id=$2)`, [id, e.id]);
  }
  redirect(back(e, formData, { notice: 'Question removed.' }));
}

/* ---------- Email templates ---------- */

export async function saveTemplate(formData) {
  const user = await guard('email.template');
  if (!(await isPlatformUser(user.id))) redirect('/forbidden'); // the wording of the emails is shared by every client
  const key = str(formData, 'key');
  const subject = str(formData, 'subject');
  const body = String(formData.get('body') ?? '').trim();
  if (!subject || !body) redirect(url('/admin/emails', { error: 'Subject and body cannot be empty.' }));
  const r = await db.one('update email_templates set subject=$2, body=$3, updated_at=now() where key=$1 returning key', [key, subject, body]);
  if (!r) redirect(url('/admin/emails', { error: 'Unknown template.' }));
  await audit(db, user.id, 'email_template.updated', 'email_template', key);
  redirect(url('/admin/emails', { notice: 'Template saved.' }));
}

// Sends a short test email to the person pressing the button, and says plainly whether it really went out.
export async function sendTestEmail() {
  const user = await guard('email.template');
  if (!(await isPlatformUser(user.id))) redirect('/forbidden');
  redirect(url('/admin/emails', await runMailTest(user)));
}

/* ---------- Users (user.manage: Super Admin and Admins) and roles (role.manage: Super Admin) ---------- */

const usersBack = (formData, params = {}) => {
  const r = str(formData, 'return_to');
  return url(r.startsWith('/admin/users') || r === '/admin/platform' ? r.split('?')[0] : '/admin/users', params);
};

// Who may change whom. The Super Admin sits above the Admins:
//  - only a Super Admin can change a Super Admin account or give or remove the Super Admin and Admin roles;
//  - an Admin manages the people of their own client(s), but cannot touch a Super Admin account and cannot hand out
//    the Admin or Super Admin role (that would let them promote themselves).
async function holdsRole(userId, key) {
  return !!(await db.one(`select 1 as x from memberships m join roles r on r.id = m.role_id where m.user_id = $1 and r.key = $2 limit 1`, [userId, key]));
}
async function isSuperUser(userId) { return holdsRole(userId, 'super_admin'); }
async function guardTarget(actor, targetId, backTo) {
  if (targetId === actor.id) return;
  const actorSuper = await isSuperUser(actor.id);
  if (!actorSuper && (await isSuperUser(targetId))) redirect(url(backTo, { error: 'Only a Super Admin can change a Super Admin account.' }));
  // An admin only manages people who belong to their own client(s). Someone connected to another client can only be changed by a Super Admin.
  if (!(await canManageUser(actor.id, targetId))) redirect(url(backTo, { error: 'You can only manage people who work for your own client.' }));
}
async function guardRoleKey(actor, roleKey, backTo) {
  const actorSuper = await isSuperUser(actor.id);
  if (roleKey === 'super_admin' && !actorSuper) redirect(url(backTo, { error: 'Only a Super Admin can give or remove the Super Admin role.' }));
  if (roleKey === 'admin' && !actorSuper) redirect(url(backTo, { error: 'Only a Super Admin can give or remove the Admin role.' }));
}

export async function inviteUser(formData) {
  const actor = await guard('user.manage');
  const email = str(formData, 'email').toLowerCase();
  const name = str(formData, 'full_name');
  const roleKey = str(formData, 'role');
  const eventId = str(formData, 'event_id');
  if (!isEmail(email) || !name) redirect(usersBack(formData, { error: 'Please enter a name and a valid email.' }));
  const role = await db.one('select id, key, name, scope from roles where key = $1', [roleKey]);
  if (!role || !VISIBLE_ROLES.includes(role.key)) redirect(usersBack(formData, { error: 'Please choose a role.' }));
  await guardRoleKey(actor, role.key, '/admin/users');
  let evId = null;
  if (role.scope === 'event') {
    if (isUuid(eventId)) evId = eventId;
    else if (!FLEXIBLE_ROLES.includes(role.key)) redirect(usersBack(formData, { error: `The ${role.name} role is for one event. Please choose the event.` }));
  }
  const chosen = formData.get('password') ? String(formData.get('password')) : '';
  if (chosen && chosen.length < 8) redirect(usersBack(formData, { error: 'The password must be at least 8 characters.' }));
  const clientId = await clientForRole(actor, role, evId, formData, usersBack(formData).split('?')[0]);
  const org = await getOrg();
  let user = await db.one('select id, email, full_name from users where lower(email) = $1', [email]);
  const isNew = !user;
  // An existing account that also belongs to another client cannot be pulled into this one by a client admin.
  if (user && !(await canManageUser(actor.id, user.id))) redirect(usersBack(formData, { error: NOT_YOURS }));
  if (user) await guardTarget(actor, user.id, usersBack(formData).split('?')[0]);
  if (!user) {
    user = await db.one(
      `insert into users (email, password_hash, full_name, status, source, must_change_password)
       values ($1,$2,$3,'active','admin_created',true) returning id, email, full_name`,
      [email, await hashPassword(randomPassword()), name]
    );
  }
  await db.query(
    `insert into memberships (user_id, role_id, org_id, event_id, granted_by) values ($1,$2,$3,$4,$5) on conflict do nothing`,
    [user.id, role.id, org.id, evId, actor.id]
  );
  if (clientId) await addClientMember(db, clientId, user.id, actor.id);
  if (isNew && chosen) {
    await setChosenPassword(user.id, chosen);
    await sendTemplate('user_invite_set', user.email, { name: user.full_name || user.email, email: user.email, role: role.name, login_url: `${appUrl()}/login` });
  } else if (isNew) await issueTemporaryLogin(user, 'user_invite', { role: role.name });
  await audit(db, actor.id, 'user.invited', 'user', user.id, { role: role.key, role_name: role.name, event_id: evId, new_account: isNew, client_id: clientId });
  redirect(usersBack(formData, { notice: isNew ? `${email} now has the ${role.name} role. ${chosen ? 'The password you set is active.' : 'A temporary login was emailed.'}` : `${email} now also has the ${role.name} role.` }));
}

export async function updateUser(formData) {
  const actor = await guard('user.manage');
  const id = str(formData, 'id');
  const email = str(formData, 'email').toLowerCase();
  const name = str(formData, 'full_name');
  const back_ = (p) => url(`/admin/users/${id}`, p);
  if (!isUuid(id)) redirect('/admin/users');
  await guardTarget(actor, id, `/admin/users/${id}`);
  if (!name || !isEmail(email)) redirect(back_({ error: 'Please enter a name and a valid email.' }));
  const clash = await db.one('select 1 as x from users where lower(email) = $1 and id <> $2', [email, id]);
  if (clash) redirect(back_({ error: 'Another account already uses that email.' }));
  await db.query(`update users set full_name=$2, email=$3, phone=$4, company=$5, job_title=$6, updated_at=now() where id=$1`, [
    id, name, email, str(formData, 'phone'), str(formData, 'company'), str(formData, 'job_title'),
  ]);
  await audit(db, actor.id, 'user.updated', 'user', id);
  redirect(back_({ notice: 'User saved.' }));
}

export async function addMembership(formData) {
  const actor = await guard('user.manage');
  const userId = str(formData, 'user_id');
  const roleKey = str(formData, 'role');
  const eventId = str(formData, 'event_id');
  const back_ = (p) => url(`/admin/users/${userId}`, p);
  if (!isUuid(userId)) redirect('/admin/users');
  const role = await db.one('select id, key, name, scope from roles where key = $1', [roleKey]);
  if (!role || !VISIBLE_ROLES.includes(role.key)) redirect(back_({ error: 'Please choose a role.' }));
  await guardTarget(actor, userId, `/admin/users/${userId}`);
  await guardRoleKey(actor, role.key, `/admin/users/${userId}`);
  let evId = null;
  if (role.scope === 'event') {
    if (isUuid(eventId)) evId = eventId;
    else if (!FLEXIBLE_ROLES.includes(role.key)) redirect(back_({ error: `The ${role.name} role is for one event. Please choose the event.` }));
  }
  const clientId = await clientForRole(actor, role, evId, formData, `/admin/users/${userId}`);
  const org = await getOrg();
  await db.query(`insert into memberships (user_id, role_id, org_id, event_id, granted_by) values ($1,$2,$3,$4,$5) on conflict do nothing`, [userId, role.id, org.id, evId, actor.id]);
  if (clientId) await addClientMember(db, clientId, userId, actor.id);
  await audit(db, actor.id, 'membership.added', 'user', userId, { role: role.key, role_name: role.name, event_id: evId, client_id: clientId });
  redirect(back_({ notice: `${role.name} role added.` }));
}

export async function removeMembership(formData) {
  const actor = await guard('user.manage');
  const id = str(formData, 'id');
  if (!isUuid(id)) redirect('/admin/users');
  const m = await db.one(`select m.id, m.user_id, m.event_id, r.key, r.name as role_name from memberships m join roles r on r.id = m.role_id where m.id = $1`, [id]);
  const target = m ? url(`/admin/users/${m.user_id}`, {}) : '/admin/users';
  if (m) {
    await guardTarget(actor, m.user_id, `/admin/users/${m.user_id}`);
    await guardRoleKey(actor, m.key, `/admin/users/${m.user_id}`);
    if (m.key === 'super_admin') {
      const supers = await db.one(`select count(*)::int as n from memberships mm join roles rr on rr.id = mm.role_id where rr.key = 'super_admin'`);
      if (supers.n <= 1) redirect(url(target, { error: 'You cannot remove the last Super Admin.' }));
    }
    await db.query('delete from memberships where id = $1', [id]);
    await audit(db, actor.id, 'membership.removed', 'user', m.user_id, { role: m.key, role_name: m.role_name, event_id: m.event_id });
  }
  redirect(url(target, { notice: 'Role removed.' }));
}

export async function setUserStatus(formData) {
  const actor = await guard('user.manage');
  const id = str(formData, 'id');
  const status = str(formData, 'status');
  if (!isUuid(id) || !['active', 'disabled'].includes(status)) redirect('/admin/users');
  if (id === actor.id) redirect(url(`/admin/users/${id}`, { error: 'You cannot disable your own account.' }));
  await guardTarget(actor, id, `/admin/users/${id}`);
  await db.query('update users set status = $2, updated_at = now() where id = $1', [id, status]);
  await audit(db, actor.id, `user.${status === 'disabled' ? 'disabled' : 'enabled'}`, 'user', id);
  redirect(url(`/admin/users/${id}`, { notice: status === 'disabled' ? 'User disabled. They can no longer log in.' : 'User enabled.' }));
}

export async function setUserPassword(formData) {
  const actor = await guard('user.manage');
  const id = str(formData, 'id');
  const pw = formData.get('password') ? String(formData.get('password')) : '';
  if (!isUuid(id)) redirect('/admin/users');
  if (pw.length < 8) redirect(url(`/admin/users/${id}`, { error: 'The password must be at least 8 characters.' }));
  if (pw !== String(formData.get('confirm') || '')) redirect(url(`/admin/users/${id}`, { error: 'The two passwords do not match.' }));
  await guardTarget(actor, id, `/admin/users/${id}`);
  const u = await db.one('select id, email from users where id = $1', [id]);
  if (!u) redirect('/admin/users');
  await setChosenPassword(u.id, pw);
  await audit(db, actor.id, 'user.password_set', 'user', u.id, { by: 'admin' });
  redirect(url(`/admin/users/${id}`, { notice: `Password set for ${u.email}. They can log in with it now.` }));
}

export async function resendUserLogin(formData) {
  const actor = await guard('user.manage');
  const id = str(formData, 'id');
  if (!isUuid(id)) redirect('/admin/users');
  await guardTarget(actor, id, `/admin/users/${id}`);
  const u = await db.one(`select id, email, full_name from users where id = $1 and status <> 'disabled'`, [id]);
  if (!u) redirect(url(`/admin/users/${id}`, { error: 'That account is disabled or missing.' }));
  await issueTemporaryLogin(u, 'login_reset');
  await audit(db, actor.id, 'user.login_resent', 'user', u.id, { by: 'admin' });
  redirect(url(`/admin/users/${id}`, { notice: `A new temporary login was emailed to ${u.email}.` }));
}

/* ---------- Role permissions ---------- */

export async function saveRolePermissions(formData) {
  const actor = await guard('role.manage');
  if (!(await isPlatformUser(actor.id))) redirect('/forbidden'); // roles are shared by every client
  // Only the Super Admin gets here (checked above), so every role on the screen may be changed.
  const top = await isSuperUser(actor.id);
  // Only the roles shown on the screen are saved; roles kept out of sight keep what they have.
  const roles = (await db.rows('select id, key, name from roles where key = any($1)', [VISIBLE_ROLES])).filter((r) => !LOCKED_ROLES.includes(r.key) && (top || r.key !== 'admin'));
  const valid = new Set(PERMISSIONS.map((p) => p.key));
  let changedRoles = 0;
  await db.tx(async (t) => {
    for (const r of roles) {
      // The Super Admin permission can never be handed to another role from this screen.
      const wanted = [...valid].filter((p) => !SUPER_ONLY.includes(p) && formData.get(`p__${r.key}__${p}`) === 'on');
      const had = new Set((await t.query('select permission from role_permissions where role_id = $1', [r.id])).rows.map((x) => x.permission));
      const added = wanted.filter((p) => !had.has(p));
      const removed = [...had].filter((p) => valid.has(p) && !wanted.includes(p) && !SUPER_ONLY.includes(p));
      if (!added.length && !removed.length) continue;
      await t.query('delete from role_permissions where role_id = $1', [r.id]);
      for (const p of wanted) await t.query('insert into role_permissions (role_id, permission) values ($1,$2)', [r.id, p]);
      changedRoles++;
      // One entry for each role that changed, naming what was switched on and off, so the audit log shows who changed what.
      await audit(t, actor.id, 'roles.permissions_saved', 'role', r.key, { role: r.key, role_name: r.name, added, removed });
    }
  });
  redirect(url('/admin/roles', { notice: changedRoles ? 'Permissions saved. They apply the next time each person opens a page.' : 'Nothing was changed.' }));
}

export async function createRole(formData) {
  const actor = await guard('role.manage');
  if (!(await isPlatformUser(actor.id))) redirect('/forbidden'); // roles are shared by every client
  const name = str(formData, 'name');
  const scope = str(formData, 'scope');
  const key = slugify(name).replace(/-/g, '_');
  if (!name || !key || !['organisation', 'event'].includes(scope)) redirect(url('/admin/roles', { error: 'Please enter a role name and choose where it applies.' }));
  const exists = await db.one('select 1 as x from roles where key = $1', [key]);
  if (exists) redirect(url('/admin/roles', { error: 'A role with that name already exists.' }));
  await db.query('insert into roles (key, name, scope, description) values ($1,$2,$3,$4)', [key, name, scope, str(formData, 'description')]);
  await audit(db, actor.id, 'role.created', 'role', key, { role_name: name, scope });
  redirect(url('/admin/roles', { notice: `${name} created with no permissions. Tick what it can do, then save.` }));
}

export async function deleteRole(formData) {
  const actor = await guard('role.manage');
  if (!(await isPlatformUser(actor.id))) redirect('/forbidden'); // roles are shared by every client
  const key = str(formData, 'key');
  if (SYSTEM_ROLES.includes(key)) redirect(url('/admin/roles', { error: 'The built-in roles cannot be deleted.' }));
  const role = await db.one('select id, name from roles where key = $1', [key]);
  if (!role) redirect('/admin/roles');
  const used = await db.one('select count(*)::int as n from memberships where role_id = $1', [role.id]);
  if (used.n > 0) redirect(url('/admin/roles', { error: `${role.name} is still assigned to ${used.n} ${used.n === 1 ? 'person' : 'people'}. Remove it from them first.` }));
  await db.query('delete from roles where id = $1', [role.id]);
  await audit(db, actor.id, 'role.deleted', 'role', key, { role_name: role.name });
  redirect(url('/admin/roles', { notice: `${role.name} deleted.` }));
}

/* ---------- Plan: stages and tasks (plan.manage) ---------- */

async function planEvent(formData) {
  const e = await eventById(str(formData, 'event_id'));
  await guard('plan.manage', e.id);
  const t = str(formData, 'tab');
  e.planTab = t.startsWith('checklist') ? 'checklist' : 'plan'; // which of the two tabs the form was on
  const ph = t.split(':')[1] || '';
  e.planPhase = ['pre', 'day', 'post', 'extra'].includes(ph) ? ph : ''; // which Checklist tab (before / event day / after)
  return e;
}
const planBack = (e, p = {}) => url(`/admin/events/${e.slug}/${e.planTab || 'plan'}`, e.planTab === 'checklist' && e.planPhase ? { phase: e.planPhase, ...p } : p);
const priorityOf = (v) => ([1, 2, 3, 4].includes(Number(v)) ? Number(v) : 2);
const dateOrNull = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);

export async function startStandardPlan(formData) {
  const e = await planEvent(formData);
  const made = await seedStandardPlan(db, e.id);
  redirect(planBack(e, made ? { notice: 'Standard plan added. Edit anything you like.' } : { error: 'This event already has a plan.' }));
}

// Adds the before / event day / after items from the manager's sheet as stages of the plan.
export async function addEventFlow(formData) {
  const e = await planEvent(formData);
  const has = await db.one(`select 1 as x from event_stages where event_id = $1 and source like 'checklist_%' limit 1`, [e.id]);
  if (has) redirect(planBack(e, { error: 'The checklist already has its before, event day and after stages.' }));
  const n = await writeChecklist(db, e.id, EXCEL_TEMPLATE.checklist);
  redirect(planBack(e, { notice: `Checklist started: before the event, event day and after the event (${n} tasks). Edit anything you like.` }));
}

export async function addStage(formData) {
  const e = await planEvent(formData);
  const name = str(formData, 'name');
  if (!name) redirect(planBack(e, { error: 'Please name the stage.' }));
  await db.query(
    `insert into event_stages (event_id, name, description, due_on, position, priority, source)
     values ($1,$2,$3,$4::date,(select coalesce(max(position),0)+1 from event_stages where event_id=$1),$5,$6)`,
    [e.id, name, str(formData, 'description'), dateOrNull(str(formData, 'due_on')), priorityOf(str(formData, 'priority')), e.planTab === 'checklist' ? `checklist_${['pre', 'day', 'post'].includes(e.planPhase) ? e.planPhase : 'extra'}` : '']
  );
  redirect(planBack(e, { notice: 'Stage added.' }));
}

export async function updateStage(formData) {
  const e = await planEvent(formData);
  const id = str(formData, 'id');
  const name = str(formData, 'name');
  if (!isUuid(id) || !name) redirect(planBack(e, { error: 'A stage needs a name.' }));
  await db.query(
    `update event_stages set name=$3, description=$4, due_on=$5::date, position=$6, priority=$7 where id=$1 and event_id=$2`,
    [id, e.id, name, str(formData, 'description'), dateOrNull(str(formData, 'due_on')), optNum(str(formData, 'position')) ?? 0, priorityOf(str(formData, 'priority'))]
  );
  redirect(planBack(e, { notice: 'Stage saved.' }));
}

export async function deleteStage(formData) {
  const e = await planEvent(formData);
  if (isUuid(str(formData, 'id'))) await db.query('delete from event_stages where id=$1 and event_id=$2', [str(formData, 'id'), e.id]);
  redirect(planBack(e, { notice: 'Stage removed with its tasks.' }));
}

const moduleOf = (v) => (FEATURE_KEYS.includes(v) ? v : '');

export async function addTask(formData) {
  const e = await planEvent(formData);
  const stageId = str(formData, 'stage_id');
  const title = str(formData, 'title');
  if (!title) redirect(planBack(e, { error: 'Please enter a task.' }));
  const stage = isUuid(stageId) ? await db.one('select id from event_stages where id=$1 and event_id=$2', [stageId, e.id]) : null;
  if (!stage) redirect(planBack(e, { error: 'Choose a stage for the task.' }));
  await db.query(
    `insert into event_tasks (stage_id, event_id, title, owner, due_on, position, depends_on, grp, module)
     values ($1,$2,$3,$4,$5::date,(select coalesce(max(position),0)+1 from event_tasks where stage_id=$1),$6,$7,$8)`,
    [stage.id, e.id, title.slice(0, 300), str(formData, 'owner').slice(0, 80), dateOrNull(str(formData, 'due_on')), str(formData, 'depends_on').slice(0, 80), str(formData, 'grp').slice(0, 80), moduleOf(str(formData, 'module'))]
  );
  redirect(planBack(e, { notice: 'Task added.' }));
}

export async function updateTask(formData) {
  const e = await planEvent(formData);
  const id = str(formData, 'id');
  const title = str(formData, 'title');
  if (!isUuid(id) || !title) redirect(planBack(e, { error: 'A task needs a title.' }));
  const asked = str(formData, 'status');
  const status = TASK_STATUS.some(([k]) => k === asked) ? asked : null;
  await db.query(
    `update event_tasks set title=$3, owner=$4, due_on=$5::date, depends_on=$6, grp=$9, module=$10,
       status = coalesce($7::text, status),
       done = case when $7::text is null then done else $8::boolean end,
       done_at = case when $7::text is null then done_at when $8::boolean then coalesce(done_at, now()) else null end
     where id=$1 and event_id=$2`,
    [id, e.id, title.slice(0, 300), str(formData, 'owner').slice(0, 80), dateOrNull(str(formData, 'due_on')), str(formData, 'depends_on').slice(0, 80), status, status ? isFinished(status) : false, str(formData, 'grp').slice(0, 80), moduleOf(str(formData, 'module'))]
  );
  redirect(planBack(e, { notice: 'Task saved.' }));
}

export async function toggleTask(formData) {
  const e = await planEvent(formData);
  const id = str(formData, 'id');
  if (isUuid(id)) await db.query(`update event_tasks set done = not done, status = case when done then 'pending' else 'done' end, done_at = case when done then null else now() end where id=$1 and event_id=$2`, [id, e.id]);
  redirect(planBack(e));
}

export async function deleteTask(formData) {
  const e = await planEvent(formData);
  if (isUuid(str(formData, 'id'))) await db.query('delete from event_tasks where id=$1 and event_id=$2', [str(formData, 'id'), e.id]);
  redirect(planBack(e, { notice: 'Task removed.' }));
}
