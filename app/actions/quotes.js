'use server';

import { redirect } from 'next/navigation';
import { db } from '@/lib/db.js';
import { guard, guardPlatform, str, url } from '@/lib/guard.js';
import { isUuid } from '@/lib/format.js';
import { eventById } from '@/lib/eventtools.js';
import { money0, dateOrNull } from '@/lib/money.js';
import { audit } from '@/lib/audit.js';

// The vendor quotes library is shared across every client, so only a Super Admin (or Owner) may add, change or remove its entries.
// Every export is callable from the browser, so each one checks its own permission.

// Return to the same sub-tab, filters and sort the person was on. Only these keys are carried, whatever the form sends.
const KEEP = ['tab', 'cat', 'q', 'sort', 'show'];
function backTo(formData, p = {}) {
  const keep = {};
  try { for (const [k, v] of new URLSearchParams(String(formData.get('ret') || ''))) if (KEEP.includes(k) && v) keep[k] = String(v).slice(0, 80); } catch { /* ignore */ }
  return url('/admin/budget', { ...keep, ...p });
}
function fields(formData) {
  return [
    str(formData, 'vendor').slice(0, 120), str(formData, 'category').slice(0, 60), str(formData, 'description').slice(0, 200),
    money0(str(formData, 'amount')), str(formData, 'unit').slice(0, 40), dateOrNull(str(formData, 'valid_until')),
    str(formData, 'contact_name').slice(0, 80), str(formData, 'contact_phone').slice(0, 40), str(formData, 'notes').slice(0, 400),
  ];
}

export async function addQuote(formData) {
  const user = await guardPlatform();
  const v = fields(formData);
  if (!v[0]) redirect(backTo(formData, { error: 'Please enter the vendor name.' }));
  const q = await db.one(
    `insert into vendor_quotes (vendor, category, description, amount, unit, valid_until, contact_name, contact_phone, notes, created_by) values ($1,$2,$3,$4,$5,$6::date,$7,$8,$9,$10) returning id`,
    [...v, user.id]
  );
  await audit(db, user.id, 'quote.added', 'vendor_quote', q.id, { vendor: v[0] });
  redirect(backTo(formData, { notice: `Quote from ${v[0]} added.` }));
}

export async function updateQuote(formData) {
  await guardPlatform();
  const id = str(formData, 'id');
  const v = fields(formData);
  if (!isUuid(id) || !v[0]) redirect(backTo(formData, { error: 'A quote needs a vendor name.' }));
  await db.query(
    `update vendor_quotes set vendor=$2, category=$3, description=$4, amount=$5, unit=$6, valid_until=$7::date, contact_name=$8, contact_phone=$9, notes=$10, updated_at=now() where id=$1`,
    [id, ...v]
  );
  redirect(backTo(formData, { notice: 'Quote saved.' }));
}

export async function deleteQuote(formData) {
  const user = await guardPlatform();
  const id = str(formData, 'id');
  if (isUuid(id)) {
    await db.query('delete from vendor_quotes where id = $1', [id]);
    await audit(db, user.id, 'quote.deleted', 'vendor_quote', id, {});
  }
  redirect(backTo(formData, { notice: 'Quote removed. Budget lines made from it keep their amounts.' }));
}

// From an event's Budget tab: copy a library quote into that event's estimate as a budget line.
export async function addQuoteToEvent(formData) {
  const e = await eventById(str(formData, 'event_id'));
  const user = await guard('budget.manage', e.id);
  const id = str(formData, 'quote_id');
  const q = isUuid(id) ? await db.one('select * from vendor_quotes where id = $1', [id]) : null;
  const to = (p = {}) => url(`/admin/events/${e.slug}/budget`, p);
  if (!q) redirect(to({ error: 'Choose a quote from the list.' }));
  const later = str(formData, 'when') === 'later';
  const item = [q.vendor, q.description || q.category].filter(Boolean).join(' - ').slice(0, 120);
  await db.query(
    `insert into budget_lines (event_id, item, immediate, later, payment_mode, quote_id, position) values ($1,$2,$3,$4,'',$5,(select coalesce(max(position),0)+1 from budget_lines where event_id = $1))`,
    [e.id, item, later ? 0 : q.amount, later ? q.amount : 0, q.id]
  );
  await audit(db, user.id, 'budget.line_from_quote', 'event', e.id, { quote: q.id });
  redirect(to({ notice: `${item} added to the estimate (${later ? 'remaining due' : 'advance paid'}). Change the amounts below if needed.` }));
}
