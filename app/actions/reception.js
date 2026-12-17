'use server';

import { redirect } from 'next/navigation';
import { db } from '@/lib/db.js';
import { guard, str, url } from '@/lib/guard.js';
import { isUuid } from '@/lib/format.js';
import { audit } from '@/lib/audit.js';

// Editing the list at the registration desk. Needs the "reception.edit" permission, which Super Admin, Admin, Event manager and the
// Registration desk role have. Interns can mark arrivals but cannot change the list.
const ARRIVAL = ['expected', 'arrived', 'not_attended'];

async function deskEvent(formData) {
  const slug = str(formData, 'slug');
  const e = await db.one('select id, slug from events where slug = $1 and deleted_at is null', [slug]);
  if (!e) redirect('/forbidden');
  const user = await guard('reception.edit', e.id);
  return { e, user, back: (extra) => redirect(url(`/reception/${e.slug}`, { q: str(formData, 'q'), show: str(formData, 'show'), ...extra })) };
}

const clean = (formData) => ({
  name: str(formData, 'full_name').slice(0, 120),
  company: str(formData, 'company').slice(0, 120),
  designation: str(formData, 'designation').slice(0, 120),
  side: str(formData, 'side') === 'host' ? 'host' : 'guest',
});

// Change a person's details and whether they have arrived.
export async function editDeskPerson(formData) {
  const { e, user, back } = await deskEvent(formData);
  const id = str(formData, 'id');
  if (!isUuid(id)) redirect('/forbidden');
  const g = await db.one('select id, event_id, status, registration_id from guests where id = $1 and event_id = $2', [id, e.id]);
  if (!g) redirect('/forbidden');
  const d = clean(formData);
  if (!d.name) back({ error: 'A person needs a name.' });
  const want = ARRIVAL.includes(str(formData, 'arrival')) ? str(formData, 'arrival') : (g.status === 'attended' ? 'arrived' : g.status === 'not_attended' ? 'not_attended' : 'expected');
  const status = want === 'arrived' ? 'attended' : want === 'not_attended' ? 'not_attended' : (g.status === 'invited' ? 'invited' : 'confirmed');
  await db.tx(async (t) => {
    await t.query('update guests set full_name = $2, company = $3, designation = $4, side = $5, status = $6 where id = $1', [g.id, d.name, d.company, d.designation, d.side, status]);
    if (g.registration_id && status !== g.status && (status === 'attended' || g.status === 'attended')) {
      await t.query(
        `update registrations set status = $2, checked_in_at = ${status === 'attended' ? 'now()' : 'null'} where id = $1 and status in ('confirmed','attended')`,
        [g.registration_id, status === 'attended' ? 'attended' : 'confirmed']
      );
    }
    await audit(t, user.id, 'guest.desk_edited', 'guest', g.id, { event: e.id });
  });
  back({ notice: `${d.name} saved.` });
}

// Add someone who turned up but is not on the list. They can be marked as arrived straight away.
export async function addWalkIn(formData) {
  const { e, user, back } = await deskEvent(formData);
  const d = clean(formData);
  if (!d.name) back({ error: 'Please enter the name.' });
  const arrived = formData.get('arrived') === 'on';
  const row = await db.one(
    `insert into guests (event_id, full_name, company, designation, side, status, invited_by) values ($1,$2,$3,$4,$5,$6,'Walk-in') returning id`,
    [e.id, d.name, d.company, d.designation, d.side, arrived ? 'attended' : 'confirmed']
  );
  await audit(db, user.id, 'guest.walk_in_added', 'guest', row.id, { event: e.id, arrived });
  back({ notice: `${d.name} added${arrived ? ' and marked as arrived' : ''}.` });
}
