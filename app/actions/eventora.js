'use server';

import { redirect } from 'next/navigation';
import { db } from '@/lib/db.js';
import { guard } from '@/lib/guard.js';
import { fromInput, isUuid } from '@/lib/format.js';
import { audit } from '@/lib/audit.js';
import { MEAL_TYPES, mealStart } from '@/lib/meals.js';
import { mealFor } from '@/lib/eventtools.js';

// Meals and Stalls: the two modules Eventora adds to Eventora. Both use the existing "itinerary.manage" permission.
const str = (f, k) => String(f.get(k) ?? '').trim();
const optInt = (v) => (v === '' || v == null || !Number.isFinite(Number(v)) ? null : Math.max(0, Math.floor(Number(v))));
const MEALS = MEAL_TYPES;
const STALL_STATUS = ['available', 'booked', 'confirmed', 'setup_done'];

async function eventOf(formData) {
  const id = str(formData, 'event_id');
  if (!isUuid(id)) redirect('/admin/events');
  const e = await db.one('select id, slug from events where id = $1', [id]);
  if (!e) redirect('/admin/events');
  return e;
}
const back = (e, tab, params = {}) => {
  const q = new URLSearchParams(params).toString();
  return `/admin/events/${e.slug}/${tab}${q ? `?${q}` : ''}`;
};

/* ---------- Meals ---------- */

const mealVals = (f) => [
  Math.min(60, Math.max(1, optInt(str(f, 'day_no')) || 1)),
  MEALS.includes(str(f, 'meal')) ? str(f, 'meal') : 'Lunch',
  mealStart(fromInput, str(f, 'starts_at')),
  str(f, 'place').slice(0, 160),
  str(f, 'menu').slice(0, 1000),
  str(f, 'dietary').slice(0, 500),
  optInt(str(f, 'expected')),
];

export async function addMeal(formData) {
  const e = await eventOf(formData);
  const user = await guard('itinerary.manage', e.id);
  const who = await mealFor(e.id, formData);
  if (who.bad) redirect(back(e, 'meals', { error: 'Choose a guest or host from the list, or Everyone.' }));
  const v = mealVals(formData);
  if (who.id && v[6] == null) v[6] = 1; // a meal for one person is one plate
  await db.query(
    `insert into event_meals (event_id, day_no, meal, starts_at, place, menu, dietary, expected, position, guest_id)
     values ($1,$2,$3,$4,$5,$6,$7,$8,(select coalesce(max(position),0)+1 from event_meals where event_id=$1),$9)`,
    [e.id, ...v, who.id]
  );
  await audit(db, user.id, 'meal.added', 'event', e.id, {});
  redirect(back(e, 'meals', { notice: who.id ? `Meal added for ${who.name}.` : 'Meal added.' }));
}

export async function updateMeal(formData) {
  const e = await eventOf(formData);
  await guard('itinerary.manage', e.id);
  const id = str(formData, 'id');
  if (!isUuid(id)) redirect(back(e, 'meals', { error: 'That meal was not found.' }));
  const who = await mealFor(e.id, formData);
  if (who.bad) redirect(back(e, 'meals', { error: 'Choose a guest or host from the list, or Everyone.' }));
  await db.query(
    `update event_meals set day_no=$3, meal=$4, starts_at=$5, place=$6, menu=$7, dietary=$8, expected=$9, guest_id=$10 where id=$1 and event_id=$2`,
    [id, e.id, ...mealVals(formData), who.id]
  );
  redirect(back(e, 'meals', { notice: 'Meal saved.' }));
}

export async function deleteMeal(formData) {
  const e = await eventOf(formData);
  await guard('itinerary.manage', e.id);
  const id = str(formData, 'id');
  if (isUuid(id)) await db.query('delete from event_meals where id=$1 and event_id=$2', [id, e.id]);
  redirect(back(e, 'meals', { notice: 'Meal removed.' }));
}

/* ---------- Stalls ---------- */

const stallVals = (f) => [
  str(f, 'stall_no').slice(0, 40),
  str(f, 'exhibitor').slice(0, 160),
  str(f, 'contact_name').slice(0, 120),
  str(f, 'phone').slice(0, 40),
  str(f, 'email').slice(0, 160),
  str(f, 'size').slice(0, 60),
  str(f, 'zone').slice(0, 80),
  STALL_STATUS.includes(str(f, 'status')) ? str(f, 'status') : 'available',
  str(f, 'notes').slice(0, 500),
];

export async function addStall(formData) {
  const e = await eventOf(formData);
  const user = await guard('itinerary.manage', e.id);
  const v = stallVals(formData);
  if (!v[0] && !v[1]) redirect(back(e, 'stalls', { error: 'Give the stall a number or an exhibitor name.' }));
  await db.query(
    `insert into event_stalls (event_id, stall_no, exhibitor, contact_name, phone, email, size, zone, status, notes, position)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,(select coalesce(max(position),0)+1 from event_stalls where event_id=$1))`,
    [e.id, ...v]
  );
  await audit(db, user.id, 'stall.added', 'event', e.id, {});
  redirect(back(e, 'stalls', { notice: 'Stall added.' }));
}

export async function updateStall(formData) {
  const e = await eventOf(formData);
  await guard('itinerary.manage', e.id);
  const id = str(formData, 'id');
  const v = stallVals(formData);
  if (!isUuid(id) || (!v[0] && !v[1])) redirect(back(e, 'stalls', { error: 'A stall needs a number or an exhibitor name.' }));
  await db.query(
    `update event_stalls set stall_no=$3, exhibitor=$4, contact_name=$5, phone=$6, email=$7, size=$8, zone=$9, status=$10, notes=$11 where id=$1 and event_id=$2`,
    [id, e.id, ...v]
  );
  redirect(back(e, 'stalls', { notice: 'Stall saved.' }));
}

export async function deleteStall(formData) {
  const e = await eventOf(formData);
  await guard('itinerary.manage', e.id);
  const id = str(formData, 'id');
  if (isUuid(id)) await db.query('delete from event_stalls where id=$1 and event_id=$2', [id, e.id]);
  redirect(back(e, 'stalls', { notice: 'Stall removed.' }));
}
