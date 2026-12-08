'use server';

import { redirect } from 'next/navigation';
import { db } from '@/lib/db.js';
import { guard, str, url } from '@/lib/guard.js';
import { isUuid, fromInput } from '@/lib/format.js';
import { eventById, eventGuest, pickPerson } from '@/lib/eventtools.js';
import { money, dateOrNull } from '@/lib/money.js';
import { audit } from '@/lib/audit.js';

// Hotel and flight options, the cab list and cab vendor quotes. Every export is callable from the browser, so each one checks its own permission.

async function travelEvent(formData) {
  const e = await eventById(str(formData, 'event_id'));
  const user = await guard('travel.manage', e.id);
  return { e, user };
}
const hotelBack = (e, p = {}) => url(`/admin/events/${e.slug}/hotel`, p);
const cabBack = (e, p = {}) => url(`/admin/events/${e.slug}/cab`, p);
const time = (v) => (/^\d{1,2}:\d{2}$/.test(v) ? v.padStart(5, '0') : '');

/* ---------- Hotel and flight options ---------- */

// Fields shared by add and update. Flights use flight_no and arr_on; hotels use the stay fields.
function optionValues(formData) {
  const rooms = Number.parseInt(str(formData, 'rooms'), 10);
  return [
    str(formData, 'leg').slice(0, 80), str(formData, 'name').slice(0, 120), dateOrNull(str(formData, 'on_date')), time(str(formData, 'dep_time')), time(str(formData, 'arr_time')),
    str(formData, 'distance').slice(0, 120), money(str(formData, 'price')), str(formData, 'notes').slice(0, 300),
    str(formData, 'flight_no').slice(0, 20).toUpperCase(), dateOrNull(str(formData, 'arr_on')), dateOrNull(str(formData, 'check_in')), dateOrNull(str(formData, 'check_out')),
    str(formData, 'room_type').slice(0, 80), Number.isFinite(rooms) && rooms > 0 && rooms < 10000 ? rooms : null, str(formData, 'address').slice(0, 200), str(formData, 'contact').slice(0, 80),
  ];
}

export async function addOption(formData) {
  const { e } = await travelEvent(formData);
  const kind = str(formData, 'kind') === 'hotel' ? 'hotel' : 'flight';
  const v = optionValues(formData);
  if (!v[1]) redirect(hotelBack(e, { error: kind === 'hotel' ? 'Please enter the hotel name.' : 'Please enter the airline.' }));
  await db.query(
    `insert into travel_options (event_id, kind, leg, name, on_date, dep_time, arr_time, distance, price, notes, flight_no, arr_on, check_in, check_out, room_type, rooms, address, contact, position)
     values ($1,$2,$3,$4,$5::date,$6,$7,$8,$9,$10,$11,$12::date,$13::date,$14::date,$15,$16,$17,$18,(select coalesce(max(position),0)+1 from travel_options where event_id = $1 and kind = $2))`,
    [e.id, kind, ...v]
  );
  redirect(hotelBack(e, { notice: kind === 'hotel' ? 'Hotel added.' : 'Flight added.' }));
}

export async function updateOption(formData) {
  const { e } = await travelEvent(formData);
  const id = str(formData, 'id');
  const v = optionValues(formData);
  if (!isUuid(id) || !v[1]) redirect(hotelBack(e, { error: 'An option needs a name.' }));
  await db.query(
    `update travel_options set leg=$3, name=$4, on_date=$5::date, dep_time=$6, arr_time=$7, distance=$8, price=$9, notes=$10, flight_no=$11, arr_on=$12::date, check_in=$13::date, check_out=$14::date, room_type=$15, rooms=$16, address=$17, contact=$18 where id=$1 and event_id=$2`,
    [id, e.id, ...v]
  );
  redirect(hotelBack(e, { notice: 'Saved.' }));
}

// Gives the chosen guests a booking filled in from a flight or hotel option (flight number, times, check-in and check-out...).
export async function assignOption(formData) {
  const { e, user } = await travelEvent(formData);
  const optId = str(formData, 'option_id');
  const opt = isUuid(optId) ? await db.one('select * from travel_options where id = $1 and event_id = $2', [optId, e.id]) : null;
  const gids = formData.getAll('guest_id').map(String).filter(isUuid).slice(0, 300);
  const uids = formData.getAll('user_id').map(String).filter(isUuid).slice(0, 300);
  const back = (p) => url(`/admin/events/${e.slug}/travel`, { ...p, ...(opt && ['flight', 'hotel'].includes(opt.kind) ? { view: opt.kind } : {}) });
  if (!opt || gids.length + uids.length === 0) redirect(back({ error: 'Choose a flight or hotel and at least one guest or host.' }));
  const people = [];
  const seen = new Set();
  for (const gid of gids) {
    const g = await eventGuest(e.id, gid);
    if (g && !seen.has(g.id)) { seen.add(g.id); people.push({ guest_id: g.id, user_id: g.user_id }); }
  }
  for (const uid of uids) {
    const fd = new FormData(); fd.set('user_id', uid);
    const p = await pickPerson(e.id, fd);
    if (p && !(p.guest_id && seen.has(p.guest_id))) { if (p.guest_id) seen.add(p.guest_id); people.push({ guest_id: p.guest_id, user_id: p.user_id }); }
  }
  const d = (x) => (x ? new Date(x).toISOString().slice(0, 10) : '');
  const isFlight = opt.kind === 'flight';
  const starts = isFlight ? (opt.on_date ? fromInput(`${d(opt.on_date)}T${opt.dep_time || '00:00'}`) : null) : (opt.check_in ? fromInput(`${d(opt.check_in)}T00:00`) : null);
  const ends = isFlight ? (opt.arr_on || opt.on_date ? fromInput(`${d(opt.arr_on || opt.on_date)}T${opt.arr_time || '00:00'}`) : null) : (opt.check_out ? fromInput(`${d(opt.check_out)}T00:00`) : null);
  const details = (isFlight
    ? [opt.leg, opt.flight_no ? `Flight ${opt.flight_no}` : '', opt.dep_time ? `departs ${opt.dep_time}` : '', opt.arr_time ? `arrives ${opt.arr_time}` : '']
    : [opt.address, opt.check_in ? `Check-in ${d(opt.check_in)}` : '', opt.check_out ? `check-out ${d(opt.check_out)}` : '', opt.room_type, opt.contact ? `Contact ${opt.contact}` : '']
  ).filter(Boolean).join(' · ');
  await db.tx(async (t) => {
    for (const p of people) {
      await t.query(
        `insert into travel_bookings (event_id, user_id, kind, provider, reference, details, starts_at, ends_at, status, option_id, guest_id) values ($1,$2,$3,$4,$5,$6,$7,$8,'booked',$9,$10)`,
        [e.id, p.user_id, opt.kind, opt.name, isFlight ? opt.flight_no : '', details, starts, ends, opt.id, p.guest_id]
      );
    }
    await audit(t, user.id, 'travel.option_assigned', 'travel_option', opt.id, { guests: people.length });
  });
  redirect(back({ notice: people.length ? `${opt.name} added for ${people.length} ${people.length === 1 ? 'guest' : 'guests'}. Edit any booking below if their details differ.` : 'None of those people are confirmed guests of this event.' }));
}

// Picks an option. Only one flight per route (leg), and one hotel, can be picked at a time; picking the picked one again undoes it.
export async function pickOption(formData) {
  const { e } = await travelEvent(formData);
  const id = str(formData, 'id');
  const row = isUuid(id) ? await db.one('select id, kind, leg, chosen from travel_options where id = $1 and event_id = $2', [id, e.id]) : null;
  if (!row) redirect(hotelBack(e, { error: 'Option not found.' }));
  await db.tx(async (t) => {
    if (row.chosen) {
      await t.query('update travel_options set chosen = false where id = $1', [row.id]);
    } else {
      await t.query(`update travel_options set chosen = false where event_id = $1 and kind = $2 and ($2 = 'hotel' or leg = $3)`, [e.id, row.kind, row.leg]);
      await t.query('update travel_options set chosen = true where id = $1', [row.id]);
    }
  });
  redirect(hotelBack(e, { notice: row.chosen ? 'Pick removed.' : 'Picked.' }));
}

export async function deleteOption(formData) {
  const { e } = await travelEvent(formData);
  const id = str(formData, 'id');
  if (isUuid(id)) await db.query('delete from travel_options where id = $1 and event_id = $2', [id, e.id]);
  redirect(hotelBack(e, { notice: 'Removed.' }));
}

/* ---------- The cab list for the vendor (the guests who need a cab) ---------- */

export async function addToCabList(formData) {
  const { e } = await travelEvent(formData);
  const id = str(formData, 'guest_id');
  if (!isUuid(id)) redirect(cabBack(e, { error: 'Choose a guest to add.' }));
  await db.query(
    `update guests set needs_cab = true, pickup_address = case when $3 <> '' then $3 else pickup_address end,
       drop_address = case when $4 <> '' then $4 else drop_address end, cab_remarks = case when $5 <> '' then $5 else cab_remarks end
     where id = $1 and event_id = $2`,
    [id, e.id, str(formData, 'pickup_address').slice(0, 300), str(formData, 'drop_address').slice(0, 300), str(formData, 'cab_remarks').slice(0, 300)]
  );
  redirect(cabBack(e, { notice: 'Added to the cab list.' }));
}

export async function saveCabGuest(formData) {
  const { e } = await travelEvent(formData);
  const id = str(formData, 'id');
  if (!isUuid(id)) redirect(cabBack(e, { error: 'Guest not found.' }));
  await db.query('update guests set phone = $3, pickup_address = $4, drop_address = $5, cab_remarks = $6 where id = $1 and event_id = $2', [
    id, e.id, str(formData, 'phone').slice(0, 40), str(formData, 'pickup_address').slice(0, 300), str(formData, 'drop_address').slice(0, 300), str(formData, 'cab_remarks').slice(0, 300),
  ]);
  redirect(cabBack(e, { notice: 'Saved.' }));
}

export async function removeFromCabList(formData) {
  const { e } = await travelEvent(formData);
  const id = str(formData, 'id');
  if (isUuid(id)) await db.query('update guests set needs_cab = false where id = $1 and event_id = $2', [id, e.id]);
  redirect(cabBack(e, { notice: 'Taken off the cab list. The guest is still on the guest list.' }));
}

/* ---------- Cab vendor quotes ---------- */

const quoteFields = (formData) => [
  str(formData, 'company').slice(0, 120),
  str(formData, 'contact_name').slice(0, 80),
  str(formData, 'contact_phone').slice(0, 40),
  str(formData, 'cab_type').slice(0, 80),
  money(str(formData, 'hours')),
  money(str(formData, 'km')),
  str(formData, 'availability').slice(0, 120),
  money(str(formData, 'price')),
  money(str(formData, 'extra_hour_price')),
  money(str(formData, 'extra_km_price')),
  money(str(formData, 'toll_parking')),
  money(str(formData, 'night_charge')),
  dateOrNull(str(formData, 'book_before')),
  str(formData, 'remarks').slice(0, 400),
];

export async function addQuote(formData) {
  const { e } = await travelEvent(formData);
  const f = quoteFields(formData);
  if (!f[0] && !f[3]) redirect(cabBack(e, { error: 'Enter the company or the cab type.' }));
  await db.query(
    `insert into cab_quotes (event_id, company, contact_name, contact_phone, cab_type, hours, km, availability, price, extra_hour_price, extra_km_price, toll_parking, night_charge, book_before, remarks)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::date,$15)`,
    [e.id, ...f]
  );
  redirect(cabBack(e, { notice: 'Quote added.' }));
}

export async function updateQuote(formData) {
  const { e } = await travelEvent(formData);
  const id = str(formData, 'id');
  if (!isUuid(id)) redirect(cabBack(e, { error: 'Quote not found.' }));
  await db.query(
    `update cab_quotes set company=$3, contact_name=$4, contact_phone=$5, cab_type=$6, hours=$7, km=$8, availability=$9, price=$10,
       extra_hour_price=$11, extra_km_price=$12, toll_parking=$13, night_charge=$14, book_before=$15::date, remarks=$16 where id=$1 and event_id=$2`,
    [id, e.id, ...quoteFields(formData)]
  );
  redirect(cabBack(e, { notice: 'Quote saved.' }));
}

export async function pickQuote(formData) {
  const { e } = await travelEvent(formData);
  const id = str(formData, 'id');
  const row = isUuid(id) ? await db.one('select id, chosen from cab_quotes where id = $1 and event_id = $2', [id, e.id]) : null;
  if (!row) redirect(cabBack(e, { error: 'Quote not found.' }));
  await db.tx(async (t) => {
    await t.query('update cab_quotes set chosen = false where event_id = $1', [e.id]);
    if (!row.chosen) await t.query('update cab_quotes set chosen = true where id = $1', [row.id]);
  });
  redirect(cabBack(e, { notice: row.chosen ? 'Pick removed.' : 'Vendor picked.' }));
}

export async function deleteQuote(formData) {
  const { e } = await travelEvent(formData);
  const id = str(formData, 'id');
  if (isUuid(id)) await db.query('delete from cab_quotes where id = $1 and event_id = $2', [id, e.id]);
  redirect(cabBack(e, { notice: 'Quote removed.' }));
}

/* ---------- Vendor view (vendor.view): add or change your own cab quote ---------- */

export async function saveVendorQuote(formData) {
  const e = await eventById(str(formData, 'event_id'));
  const user = await guard('vendor.view', e.id);
  const back = (p = {}) => url(`/vendor/${e.slug}`, p);
  const f = quoteFields(formData);
  if (!f[3] && !f[7]) redirect(back({ error: 'Enter the cab type and your price.' }));
  const id = str(formData, 'id');
  if (isUuid(id)) {
    // Only a quote this vendor made, and only until the organiser has picked it.
    const mine = await db.one('select id, chosen from cab_quotes where id = $1 and event_id = $2 and vendor_user_id = $3', [id, e.id, user.id]);
    if (!mine) redirect(back({ error: 'That quote is not yours to change.' }));
    if (mine.chosen) redirect(back({ error: 'This quote has been accepted, so it can no longer be changed here. Contact the organiser.' }));
    await db.query(
      `update cab_quotes set company=$3, contact_name=$4, contact_phone=$5, cab_type=$6, hours=$7, km=$8, availability=$9, price=$10,
         extra_hour_price=$11, extra_km_price=$12, toll_parking=$13, night_charge=$14, book_before=$15::date, remarks=$16 where id=$1 and event_id=$2`,
      [id, e.id, ...f]
    );
  } else {
    await db.query(
      `insert into cab_quotes (event_id, vendor_user_id, company, contact_name, contact_phone, cab_type, hours, km, availability, price, extra_hour_price, extra_km_price, toll_parking, night_charge, book_before, remarks)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15::date,$16)`,
      [e.id, user.id, ...f]
    );
  }
  await audit(db, user.id, 'vendor.quote_saved', 'event', e.id, {});
  redirect(back({ notice: 'Your quote is saved. The organiser can see it.' }));
}

export async function deleteVendorQuote(formData) {
  const e = await eventById(str(formData, 'event_id'));
  const user = await guard('vendor.view', e.id);
  const id = str(formData, 'id');
  if (isUuid(id)) await db.query('delete from cab_quotes where id = $1 and event_id = $2 and vendor_user_id = $3 and not chosen', [id, e.id, user.id]);
  redirect(url(`/vendor/${e.slug}`, { notice: 'Quote removed.' }));
}
