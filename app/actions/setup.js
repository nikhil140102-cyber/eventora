'use server';

import crypto from 'node:crypto';
import { redirect } from 'next/navigation';
import { db } from '@/lib/db.js';
import { guard, str } from '@/lib/guard.js';
import { audit } from '@/lib/audit.js';
import { fromInput, isUuid } from '@/lib/format.js';
import { backTo, eventById, groupOf, httpUrl, optNum, pickPerson, registeredUser } from '@/lib/eventtools.js';
import { FEATURES, KINDS, eventFeatures, kindOtherFrom, presetFor, writeFeatures } from '@/lib/features.js';
import { enableMealQuestions } from '@/lib/formfields.js';
import { MEAL_TYPES, mealStart } from '@/lib/meals.js';
import { BOOKING_STATUS, OCCUPANCY } from '@/lib/bookstatus.js';
import { bulkIds, bulkSet, plural } from '@/lib/bulkedit.js';
import { getOrg } from '@/lib/permissions.js';
import { templateFromEvent } from '@/lib/templates.js';

// Every export here is callable from the browser, so each one checks its own permission.

const bk = (e, formData, tab, p) => backTo(e, formData, p, tab);

/* ---------- Setup: kind, approval, review link, feature switches (event.setup) ---------- */

export async function saveSetup(formData) {
  const e = await eventById(str(formData, 'event_id'));
  const actor = await guard('event.setup', e.id);
  const kind = str(formData, 'kind');
  if (!KINDS.some((k) => k.key === kind)) redirect(bk(e, formData, 'setup', { error: 'Please choose the type of event.' }));
  const kindOther = kindOtherFrom(formData, kind);
  if (kind === 'other' && !kindOther) redirect(bk(e, formData, 'setup', { error: 'Please describe the type of event (for example, a wedding or a product launch).' }));
  const keys = formData.get('apply_preset') === 'on' ? presetFor(kind) : FEATURES.filter((f) => formData.get(`f_${f.key}`) === 'on').map((f) => f.key);
  const before = await eventFeatures(e.id);
  const hadMeals = before.has('meals');
  await db.tx(async (t) => {
    // Every registration is reviewed first, for every event: there is no switch for it any more.
    await t.query('update events set kind = $2, kind_other = $3, approval_required = true where id = $1', [e.id, kind, kindOther]);
    await writeFeatures(t, e.id, keys);
    // Meals just switched on: the Veg / Non-veg and allergy questions join the registration form.
    if (!hadMeals && keys.includes('meals')) await enableMealQuestions(t, e.id);
    // Name the modules that were switched on or off, so the Audit log can say what changed.
    const label = (k) => FEATURES.find((f) => f.key === k)?.label || k;
    const nowOn = new Set(keys);
    const on = FEATURES.filter((f) => !f.hidden && nowOn.has(f.key) && !before.has(f.key)).map((f) => label(f.key));
    const off = FEATURES.filter((f) => !f.hidden && !nowOn.has(f.key) && before.has(f.key)).map((f) => label(f.key));
    await audit(t, actor.id, 'event.setup_saved', 'event', e.id, { kind, kind_other: kindOther, features: keys, on, off });
  });
  redirect(bk(e, formData, 'setup', { notice: formData.get('apply_preset') === 'on' ? 'Saved. The features were set from the type of event.' : 'Setup saved.' }));
}

// Keeps this event's setup (type, format, features, guest settings and plan) as a template for future events.
// Saving again under the same name replaces that template.
export async function saveAsTemplate(formData) {
  const e = await eventById(str(formData, 'event_id'));
  await guard('event.edit', e.id);
  const actor = await guard('event.create');
  const name = str(formData, 'template_name').slice(0, 60);
  if (!name) redirect(bk(e, formData, null, { error: 'Please give the template a name.' }));
  const org = await getOrg();
  const settings = await templateFromEvent(db, e);
  // A template belongs to the client of the event it was made from, so another client never sees it or overwrites it.
  const ev = await db.one('select client_id from events where id = $1', [e.id]);
  const had = await db.one('select id from event_templates where org_id = $1 and name = $2 and client_id = $3', [org.id, name, ev.client_id]);
  const row = had
    ? await db.one(`update event_templates set settings = $2::jsonb, created_by = $3, updated_at = now() where id = $1 returning id`, [had.id, JSON.stringify(settings), actor.id])
    : await db.one(`insert into event_templates (org_id, name, settings, created_by, client_id) values ($1,$2,$3::jsonb,$4,$5) returning id`, [org.id, name, JSON.stringify(settings), actor.id, ev.client_id]);
  row.is_new = !had;
  await audit(db, actor.id, 'template.saved', 'event_template', row.id, { name, from_event: e.id });
  redirect(bk(e, formData, null, { notice: row.is_new ? `Saved as the template "${name}". You can start a new event from it on the Events page.` : `The template "${name}" was updated.` }));
}

export async function addLandingLink(formData) {
  const e = await eventById(str(formData, 'event_id'));
  await guard('event.setup', e.id);
  const link = httpUrl(str(formData, 'url'));
  if (!link) redirect(bk(e, formData, 'setup', { error: 'Please enter the landing-page address, starting with https://' }));
  await db.query(
    `insert into event_landing_links (event_id, url, label, source, position) values ($1,$2,$3,$4,(select coalesce(max(position),0)+1 from event_landing_links where event_id=$1))`,
    [e.id, link, str(formData, 'label'), str(formData, 'source')]
  );
  redirect(bk(e, formData, 'setup', { notice: 'Landing page added.' }));
}

export async function updateLandingLink(formData) {
  const e = await eventById(str(formData, 'event_id'));
  await guard('event.setup', e.id);
  const id = str(formData, 'id');
  const link = httpUrl(str(formData, 'url'));
  if (!isUuid(id) || !link) redirect(bk(e, formData, 'setup', { error: 'Please enter a valid address.' }));
  await db.query('update event_landing_links set url=$3, label=$4, source=$5 where id=$1 and event_id=$2', [id, e.id, link, str(formData, 'label'), str(formData, 'source')]);
  redirect(bk(e, formData, 'setup', { notice: 'Landing page saved.' }));
}

export async function deleteLandingLink(formData) {
  const e = await eventById(str(formData, 'event_id'));
  await guard('event.setup', e.id);
  if (isUuid(str(formData, 'id'))) await db.query('delete from event_landing_links where id=$1 and event_id=$2', [str(formData, 'id'), e.id]);
  redirect(bk(e, formData, 'setup', { notice: 'Landing page removed.' }));
}

export async function addExtra(formData) {
  const e = await eventById(str(formData, 'event_id'));
  await guard('event.setup', e.id);
  const title = str(formData, 'title');
  if (!title) redirect(bk(e, formData, 'setup', { error: 'Please give the extra a title, for example "Driver details".' }));
  const who = str(formData, 'user_id');
  if (who && !(await registeredUser(e.id, who))) redirect(bk(e, formData, 'setup', { error: 'That person is not registered for this event.' }));
  await db.query(
    `insert into event_extras (event_id, user_id, title, details, position) values ($1,$2,$3,$4,(select coalesce(max(position),0)+1 from event_extras where event_id=$1))`,
    [e.id, who || null, title, str(formData, 'details')]
  );
  redirect(bk(e, formData, 'setup', { notice: 'Extra added.' }));
}

export async function updateExtra(formData) {
  const e = await eventById(str(formData, 'event_id'));
  await guard('event.setup', e.id);
  const id = str(formData, 'id');
  const title = str(formData, 'title');
  if (!isUuid(id) || !title) redirect(bk(e, formData, 'setup', { error: 'An extra needs a title.' }));
  await db.query('update event_extras set title=$3, details=$4 where id=$1 and event_id=$2', [id, e.id, title, str(formData, 'details')]);
  redirect(bk(e, formData, 'setup', { notice: 'Extra saved.' }));
}

export async function deleteExtra(formData) {
  const e = await eventById(str(formData, 'event_id'));
  await guard('event.setup', e.id);
  if (isUuid(str(formData, 'id'))) await db.query('delete from event_extras where id=$1 and event_id=$2', [str(formData, 'id'), e.id]);
  redirect(bk(e, formData, 'setup', { notice: 'Extra removed.' }));
}

// The key a landing page (or HubSpot workflow) uses to post registrations to this event.
export async function regenerateSyncKey(formData) {
  const e = await eventById(str(formData, 'event_id'));
  const actor = await guard('event.setup', e.id);
  const clear = str(formData, 'clear') === '1';
  const key = clear ? null : `avc_${crypto.randomBytes(24).toString('hex')}`;
  await db.query('update events set sync_key = $2 where id = $1', [e.id, key]);
  await audit(db, actor.id, clear ? 'event.sync_key_cleared' : 'event.sync_key_created', 'event', e.id);
  redirect(bk(e, formData, 'setup', { notice: clear ? 'The sync key was removed. Landing pages can no longer post registrations.' : 'New sync key created. Any older key stopped working.' }));
}

/* ---------- Guest groups (contact.manage) ---------- */

export async function addGroup(formData) {
  const e = await eventById(str(formData, 'event_id'));
  await guard('contact.manage', e.id);
  const name = str(formData, 'name');
  if (!name) redirect(bk(e, formData, 'contacts', { error: 'Please name the group, for example "Team A".' }));
  await db.query(
    `insert into event_groups (event_id, name, position) values ($1,$2,(select coalesce(max(position),0)+1 from event_groups where event_id=$1))`,
    [e.id, name]
  );
  redirect(bk(e, formData, 'contacts', { notice: 'Group added.' }));
}

export async function renameGroup(formData) {
  const e = await eventById(str(formData, 'event_id'));
  const actor = await guard('contact.manage', e.id);
  const id = str(formData, 'id');
  const name = str(formData, 'name');
  if (!isUuid(id) || !name) redirect(bk(e, formData, 'contacts', { error: 'A group needs a name.' }));
  const found = await db.one('select id from event_groups where id=$1 and event_id=$2', [id, e.id]);
  if (!found) redirect(bk(e, formData, 'contacts', { error: 'That group was not found.' }));
  // The Edit window also sends the contact person(s) of the group: the ticked contacts now look after this group, and a contact
  // that looked after it and is no longer ticked goes back to Everyone. A contact looks after one group (or everyone).
  const withContacts = str(formData, 'contacts_sent') === '1';
  const ids = bulkIds(formData, 'contact_ids');
  await db.tx(async (t) => {
    await t.query('update event_groups set name=$3 where id=$1 and event_id=$2', [id, e.id, name]);
    if (withContacts) {
      await t.query(`update event_contacts set group_id = null where event_id = $1 and group_id = $2 and not (id = any($3::uuid[]))`, [e.id, id, ids]);
      if (ids.length) await t.query(`update event_contacts set group_id = $2 where event_id = $1 and id = any($3::uuid[]) and not is_escalation`, [e.id, id, ids]);
      await audit(t, actor.id, 'groups.contacts_set', 'event', e.id, { group: name, contacts: ids.length });
    }
  });
  redirect(bk(e, formData, 'contacts', { notice: withContacts ? `Group saved. ${ids.length ? `${plural(ids.length, 'contact')} now looks after ${name}.`.replace('contacts now looks', 'contacts now look') : `No contact person is set for ${name}, so guests see the general contacts.`}` : 'Group saved.' }));
}

// The Guests in groups panel: the ticked guests (confirmed or attended) all move to the chosen group, or to no group.
export async function moveGuestsToGroup(formData) {
  const e = await eventById(str(formData, 'event_id'));
  const actor = await guard('contact.manage', e.id);
  const keep = str(formData, 'grp') ? { grp: str(formData, 'grp') } : {};
  const ids = bulkIds(formData);
  if (!ids.length) redirect(bk(e, formData, 'contacts', { ...keep, error: 'Tick at least one guest first.' }));
  const raw = str(formData, 'group_id');
  if (!raw) redirect(bk(e, formData, 'contacts', { ...keep, error: 'Choose the group to move them to, or No group.' }));
  let gid = null;
  let label = 'no group';
  if (raw !== '__none') {
    const g = isUuid(raw) ? await db.one('select id, name from event_groups where id = $1 and event_id = $2', [raw, e.id]) : null;
    if (!g) redirect(bk(e, formData, 'contacts', { ...keep, error: 'That group was not found.' }));
    gid = g.id; label = g.name;
  }
  const n = await bulkSet('registrations', e.id, ids, [['group_id', gid]], { where: `status in ('confirmed','attended')` });
  await audit(db, actor.id, 'groups.guests_moved', 'event', e.id, { guests: n, group: label });
  redirect(bk(e, formData, 'contacts', { ...keep, notice: `${plural(n, 'guest')} moved to ${label}.` }));
}

export async function deleteGroup(formData) {
  const e = await eventById(str(formData, 'event_id'));
  await guard('contact.manage', e.id);
  if (isUuid(str(formData, 'id'))) await db.query('delete from event_groups where id=$1 and event_id=$2', [str(formData, 'id'), e.id]);
  redirect(bk(e, formData, 'contacts', { notice: 'Group removed. Its guests are now ungrouped.' }));
}

// Splits everyone who is coming (confirmed or attended, in the order they registered) into equal groups.
export async function autoAssignGroups(formData) {
  const e = await eventById(str(formData, 'event_id'));
  const actor = await guard('contact.manage', e.id);
  const groups = await db.rows('select id from event_groups where event_id = $1 order by position, created_at', [e.id]);
  if (groups.length === 0) redirect(bk(e, formData, 'contacts', { error: 'Add at least one group first.' }));
  const regs = await db.rows(`select id from registrations where event_id = $1 and status in ('confirmed','attended') order by created_at, id`, [e.id]);
  const size = Math.max(1, Math.ceil(regs.length / groups.length));
  await db.tx(async (t) => {
    await t.query(`update registrations set group_id = null where event_id = $1`, [e.id]);
    for (const [i, r] of regs.entries()) await t.query('update registrations set group_id = $2 where id = $1', [r.id, groups[Math.min(groups.length - 1, Math.floor(i / size))].id]);
    await audit(t, actor.id, 'groups.auto_assigned', 'event', e.id, { guests: regs.length, groups: groups.length });
  });
  redirect(bk(e, formData, 'contacts', { notice: `${regs.length} guests were split across ${groups.length} ${groups.length === 1 ? 'group' : 'groups'}, about ${size} each.` }));
}

/* ---------- Itinerary (itinerary.manage) ---------- */

const ITEM_TYPES = ['session', 'flight', 'pickup', 'transfer', 'hotel', 'meal', 'other'];

export async function addItineraryItem(formData) {
  const e = await eventById(str(formData, 'event_id'));
  await guard('itinerary.manage', e.id);
  const title = str(formData, 'title');
  const type = str(formData, 'type');
  if (!title || !ITEM_TYPES.includes(type)) redirect(bk(e, formData, 'itinerary', { error: 'An item needs a title and a type.' }));
  const who = str(formData, 'who'); // all | group | guest
  let userId = null;
  let guestId = null;
  let groupId = null;
  if (who === 'guest') {
    const u = await pickPerson(e.id, formData);
    if (!u) redirect(bk(e, formData, 'itinerary', { error: 'Choose a guest or host for this item.' }));
    userId = u.user_id; guestId = u.guest_id;
  } else if (who === 'group') {
    const g = await groupOf(e.id, str(formData, 'group_id'));
    if (!g) redirect(bk(e, formData, 'itinerary', { error: 'Choose a group for this item (add groups on the Contacts tab).' }));
    groupId = g.id;
  }
  await db.query(
    `insert into itinerary_items (event_id, user_id, group_id, type, title, starts_at, ends_at, location, notes, guest_id) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
    [e.id, userId, groupId, type, title, fromInput(str(formData, 'starts_at')), fromInput(str(formData, 'ends_at')), str(formData, 'location'), str(formData, 'notes'), guestId]
  );
  redirect(bk(e, formData, 'itinerary', { notice: 'Itinerary item added.' }));
}

export async function updateItineraryItem(formData) {
  const e = await eventById(str(formData, 'event_id'));
  await guard('itinerary.manage', e.id);
  const id = str(formData, 'id');
  const title = str(formData, 'title');
  const type = str(formData, 'type');
  if (!isUuid(id) || !title || !ITEM_TYPES.includes(type)) redirect(bk(e, formData, 'itinerary', { error: 'An item needs a title and a type.' }));
  await db.query(
    `update itinerary_items set type=$3, title=$4, starts_at=$5, ends_at=$6, location=$7, notes=$8 where id=$1 and event_id=$2`,
    [id, e.id, type, title, fromInput(str(formData, 'starts_at')), fromInput(str(formData, 'ends_at')), str(formData, 'location'), str(formData, 'notes')]
  );
  redirect(bk(e, formData, 'itinerary', { notice: 'Itinerary item saved.' }));
}

export async function deleteItineraryItem(formData) {
  const e = await eventById(str(formData, 'event_id'));
  await guard('itinerary.manage', e.id);
  if (isUuid(str(formData, 'id'))) await db.query('delete from itinerary_items where id=$1 and event_id=$2', [str(formData, 'id'), e.id]);
  redirect(bk(e, formData, 'itinerary', { notice: 'Itinerary item removed.' }));
}

/* ---------- Tickets and hotel stay (travel.manage) ---------- */

const BOOKING_KINDS = ['flight', 'hotel', 'cab', 'other'];
const CAB_COLS = ['from_place', 'to_place', 'driver_name', 'driver_phone', 'vehicle_no'];
// A cab keeps all five; a flight keeps only its From and To city (in the same two columns); a stay keeps none.
const keepsCol = (kind, c) => kind === 'cab' || (kind === 'flight' && (c === 'from_place' || c === 'to_place'));
const cabVals = (formData, kind) => CAB_COLS.map((c) => (keepsCol(kind, c) ? str(formData, c).slice(0, 200) : ''));
// The room occupancy only means something for a stay.
const occVal = (v, kind) => (kind === 'hotel' && OCCUPANCY.includes(v) ? v : '');

export async function addBooking(formData) {
  const e = await eventById(str(formData, 'event_id'));
  await guard('travel.manage', e.id);
  const u = await pickPerson(e.id, formData);
  const kind = str(formData, 'kind');
  if (!u || !BOOKING_KINDS.includes(kind)) redirect(bk(e, formData, 'travel', { error: 'Choose a guest or host and the kind of booking.' }));
  const status = BOOKING_STATUS.includes(str(formData, 'status')) ? str(formData, 'status') : 'booked';
  await db.query(
    `insert into travel_bookings (event_id, user_id, kind, provider, reference, details, starts_at, ends_at, status, from_place, to_place, driver_name, driver_phone, vehicle_no, guest_id, occupancy) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
    [e.id, u.user_id, kind, str(formData, 'provider'), str(formData, 'reference'), str(formData, 'details'), fromInput(str(formData, 'starts_at')), fromInput(str(formData, 'ends_at')), status, ...cabVals(formData, kind), u.guest_id, occVal(str(formData, 'occupancy'), kind)]
  );
  redirect(bk(e, formData, 'travel', { notice: `${kind === 'cab' ? 'Cab' : kind === 'flight' ? 'Flight' : kind === 'hotel' ? 'Hotel' : 'Booking'} added for ${u.name}.`, view: kind }));
}

// One "Add" for a guest or host: tick Cab, Flight and/or Stay and hotel, fill in each, and one booking per ticked kind is added together.
// Each kind's fields are sent with the kind in front of the name (cab__provider, flight__reference, hotel__starts_at ...).
export async function addTripEntries(formData) {
  const e = await eventById(str(formData, 'event_id'));
  await guard('travel.manage', e.id);
  const asked = [...new Set(formData.getAll('kinds').map(String))];
  const kinds = asked.filter((k) => ['cab', 'flight', 'hotel'].includes(k));
  const withMeals = asked.includes('meals');
  if (!kinds.length && !withMeals) redirect(bk(e, formData, 'travel', { error: 'Tick at least one of Cab, Flight, Stay and hotel or Meals.' }));
  if (withMeals) {
    await guard('itinerary.manage', e.id);
    if (!(await eventFeatures(e.id)).has('meals')) redirect(bk(e, formData, 'travel', { error: 'Meals is switched off for this event. Turn it on in Setup first.' }));
  }
  // Cab, Flight and Stay belong to one guest or host. A meal is for one guest or host too, or for Everyone (the whole event).
  const everyone = !kinds.length && str(formData, 'guest_id') === 'all';
  if (kinds.length && str(formData, 'guest_id') === 'all') redirect(bk(e, formData, 'travel', { error: 'Choose a guest or host. Everyone is only for meals.' }));
  const u = everyone ? null : await pickPerson(e.id, formData);
  if (!everyone && !u) redirect(bk(e, formData, 'travel', { error: kinds.length ? 'Choose a guest or host.' : 'Choose the guest or host this meal is for, or Everyone.' }));
  const get = (k, n) => str(formData, `${k}__${n}`);
  await db.tx(async (t) => {
    for (const k of kinds) {
      const status = BOOKING_STATUS.includes(get(k, 'status')) ? get(k, 'status') : 'booked';
      const cab = CAB_COLS.map((c) => (keepsCol(k, c) ? get(k, c).slice(0, 200) : ''));
      await t.query(
        `insert into travel_bookings (event_id, user_id, kind, provider, reference, details, starts_at, ends_at, status, from_place, to_place, driver_name, driver_phone, vehicle_no, guest_id, occupancy) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
        [e.id, u.user_id, k, get(k, 'provider'), get(k, 'reference'), get(k, 'details'), fromInput(get(k, 'starts_at')), fromInput(get(k, 'ends_at')), status, ...cab, u.guest_id, occVal(get(k, 'occupancy'), k)]
      );
    }
    if (withMeals) {
      const day = Math.min(60, Math.max(1, optNum(get('meals', 'day_no')) || 1));
      const meal = MEAL_TYPES.includes(get('meals', 'meal')) ? get('meals', 'meal') : 'Lunch';
      await t.query(
        `insert into event_meals (event_id, day_no, meal, starts_at, place, menu, dietary, position, guest_id)
         values ($1,$2,$3,$4,$5,$6,$7,(select coalesce(max(position),0)+1 from event_meals where event_id=$1),$8)`,
        [e.id, day, meal, mealStart(fromInput, get('meals', 'starts_at')), get('meals', 'place').slice(0, 160), get('meals', 'menu').slice(0, 1000), get('meals', 'dietary').slice(0, 500), u ? u.guest_id : null]
      );
    }
  });
  const names = { cab: 'cab', flight: 'flight', hotel: 'stay' };
  const parts = kinds.map((k) => names[k]);
  if (withMeals) parts.push('meal');
  const what = parts.join(', ');
  const text = `${what.charAt(0).toUpperCase()}${what.slice(1)} added${u ? ` for ${u.name}` : ''}.`;
  if (!kinds.length) redirect(bk(e, formData, 'meals', { notice: text }));
  redirect(bk(e, formData, 'travel', { notice: text, view: kinds[0] }));
}

export async function updateBooking(formData) {
  const e = await eventById(str(formData, 'event_id'));
  await guard('travel.manage', e.id);
  const id = str(formData, 'id');
  const kind = str(formData, 'kind');
  const status = str(formData, 'status');
  if (!isUuid(id) || !BOOKING_KINDS.includes(kind) || !BOOKING_STATUS.includes(status)) redirect(bk(e, formData, 'travel', { error: 'Please check the booking.' }));
  await db.query(
    `update travel_bookings set kind=$3, provider=$4, reference=$5, details=$6, starts_at=$7, ends_at=$8, status=$9, from_place=$10, to_place=$11, driver_name=$12, driver_phone=$13, vehicle_no=$14, occupancy=$15, updated_at=now() where id=$1 and event_id=$2`,
    [id, e.id, kind, str(formData, 'provider'), str(formData, 'reference'), str(formData, 'details'), fromInput(str(formData, 'starts_at')), fromInput(str(formData, 'ends_at')), status, ...cabVals(formData, kind), occVal(str(formData, 'occupancy'), kind)]
  );
  redirect(bk(e, formData, 'travel', { notice: 'Booking saved.', view: kind }));
}

// Bulk edit on the Itinerary lists (Cab, Flight, Stay and hotel, All): the ticked entries all get the chosen status, provider or (for stays) occupancy.
// A box left on "No change" (or empty) leaves that field alone.
export async function bulkUpdateBookings(formData) {
  const e = await eventById(str(formData, 'event_id'));
  const actor = await guard('travel.manage', e.id);
  const view = ['cab', 'flight', 'hotel', 'all'].includes(str(formData, 'view')) ? str(formData, 'view') : '';
  const fail = (m) => redirect(bk(e, formData, 'travel', { error: m, view }));
  const ids = bulkIds(formData);
  if (!ids.length) fail('Tick at least one entry first.');
  const changes = [];
  const status = str(formData, 'status');
  if (status) {
    if (!BOOKING_STATUS.includes(status)) fail('Invalid status.');
    changes.push(['status', status]);
  }
  const provider = str(formData, 'provider').slice(0, 120);
  if (provider) changes.push(['provider', provider]);
  const occ = str(formData, 'occupancy');
  if (occ && occ !== 'clear' && !OCCUPANCY.includes(occ)) fail('Invalid occupancy.');
  const touched = new Set();
  const also = 'updated_at = now()';
  if (changes.length) {
    const rows = await db.rows(
      `update travel_bookings set ${changes.map(([c], i) => `${c} = $${i + 3}`).join(', ')}, ${also} where event_id = $1 and id = any($2::uuid[]) and kind in ('cab','flight','hotel','other') returning id`,
      [e.id, ids, ...changes.map(([, v]) => v)]
    );
    rows.forEach((r) => touched.add(r.id));
  }
  if (occ) {
    // Occupancy belongs to stays only: other kinds in the ticked rows are left alone.
    const rows = await db.rows(`update travel_bookings set occupancy = $3, ${also} where event_id = $1 and id = any($2::uuid[]) and kind = 'hotel' returning id`, [e.id, ids, occ === 'clear' ? '' : occ]);
    rows.forEach((r) => touched.add(r.id));
  }
  if (!changes.length && !occ) fail('Choose what to change for the ticked entries.');
  await audit(db, actor.id, 'booking.bulk_updated', 'event', e.id, { count: touched.size, fields: [...changes.map(([c]) => c), ...(occ ? ['occupancy'] : [])] });
  redirect(bk(e, formData, 'travel', { notice: `${plural(touched.size, 'entry', 'entries')} updated.`, view }));
}

export async function deleteBooking(formData) {
  const e = await eventById(str(formData, 'event_id'));
  await guard('travel.manage', e.id);
  if (isUuid(str(formData, 'id'))) await db.query('delete from travel_bookings where id=$1 and event_id=$2', [str(formData, 'id'), e.id]);
  redirect(bk(e, formData, 'travel', { notice: 'Booking removed.', view: ['cab', 'flight', 'hotel'].includes(str(formData, 'view')) ? str(formData, 'view') : '' }));
}
