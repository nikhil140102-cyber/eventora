'use server';

import { redirect } from 'next/navigation';
import { db } from '@/lib/db.js';
import { guard, str, url } from '@/lib/guard.js';
import { isUuid } from '@/lib/format.js';
import { eventById } from '@/lib/eventtools.js';
import { money, money0, dateOrNull } from '@/lib/money.js';
import { audit } from '@/lib/audit.js';
import { STANDARD_BUDGET_LINES } from '@/lib/budget.js';

// The budget: what we plan to spend (budget lines) and what was spent (expenses). Every export is callable from the browser.

async function budgetEvent(formData) {
  const e = await eventById(str(formData, 'event_id'));
  const user = await guard('budget.manage', e.id);
  return { e, user };
}
const back = (e, p = {}) => url(`/admin/events/${e.slug}/budget`, p);

export async function saveBudgetTotal(formData) {
  const { e, user } = await budgetEvent(formData);
  const total = money0(str(formData, 'budget_total'));
  await db.query('update events set budget_total = $2 where id = $1', [e.id, total]);
  await audit(db, user.id, 'budget.total_saved', 'event', e.id, { total });
  redirect(back(e, { notice: 'Event budget saved.' }));
}

export async function addLine(formData) {
  const { e } = await budgetEvent(formData);
  const item = str(formData, 'item').slice(0, 120);
  if (!item) redirect(back(e, { error: 'Please enter the item.' }));
  await db.query(
    `insert into budget_lines (event_id, item, immediate, later, payment_mode, position) values ($1,$2,$3,$4,$5,(select coalesce(max(position),0)+1 from budget_lines where event_id = $1))`,
    [e.id, item, money0(str(formData, 'immediate')), money0(str(formData, 'later')), str(formData, 'payment_mode').slice(0, 40)]
  );
  redirect(back(e, { notice: 'Budget line added.' }));
}

export async function updateLine(formData) {
  const { e } = await budgetEvent(formData);
  const id = str(formData, 'id');
  const item = str(formData, 'item').slice(0, 120);
  if (!isUuid(id) || !item) redirect(back(e, { error: 'A budget line needs an item.' }));
  await db.query('update budget_lines set item=$3, immediate=$4, later=$5, payment_mode=$6 where id=$1 and event_id=$2', [
    id, e.id, item, money0(str(formData, 'immediate')), money0(str(formData, 'later')), str(formData, 'payment_mode').slice(0, 40),
  ]);
  redirect(back(e, { notice: 'Saved.' }));
}

export async function deleteLine(formData) {
  const { e } = await budgetEvent(formData);
  const id = str(formData, 'id');
  if (isUuid(id)) await db.query('delete from budget_lines where id = $1 and event_id = $2', [id, e.id]);
  redirect(back(e, { notice: 'Budget line removed.' }));
}

// The item list from the manager's Estimate Budget sheet, with empty amounts to fill in.
export async function loadStandardLines(formData) {
  const { e } = await budgetEvent(formData);
  const has = await db.one('select count(*)::int as n from budget_lines where event_id = $1', [e.id]);
  if (has.n > 0) redirect(back(e, { error: 'This event already has budget lines.' }));
  let pos = 0;
  for (const item of STANDARD_BUDGET_LINES) await db.query('insert into budget_lines (event_id, item, position) values ($1,$2,$3)', [e.id, item, ++pos]);
  redirect(back(e, { notice: `Added ${STANDARD_BUDGET_LINES.length} usual items. Fill in the amounts.` }));
}

const expenseFields = (formData) => [
  dateOrNull(str(formData, 'spent_on')),
  str(formData, 'category').slice(0, 80),
  str(formData, 'sub_category').slice(0, 120),
  money0(str(formData, 'amount')),
  money0(str(formData, 'gst_input')),
  str(formData, 'payment_mode').slice(0, 40),
  str(formData, 'paid_by').slice(0, 80),
  money0(str(formData, 'repaid')),
  money0(str(formData, 'tds')),
  formData.get('cc_spend') === 'on',
  formData.get('invoice_added') === 'on',
  str(formData, 'note').slice(0, 300),
];

export async function addExpense(formData) {
  const { e } = await budgetEvent(formData);
  const f = expenseFields(formData);
  if (!f[1] && !f[2]) redirect(back(e, { error: 'Enter a category or a sub-category.' }));
  if (f[3] <= 0) redirect(back(e, { error: 'Enter the amount.' }));
  await db.query(
    `insert into budget_expenses (event_id, spent_on, category, sub_category, amount, gst_input, payment_mode, paid_by, repaid, tds, cc_spend, invoice_added, note)
     values ($1,$2::date,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
    [e.id, ...f]
  );
  redirect(back(e, { notice: 'Expense recorded.' }));
}

export async function updateExpense(formData) {
  const { e } = await budgetEvent(formData);
  const id = str(formData, 'id');
  if (!isUuid(id)) redirect(back(e, { error: 'Expense not found.' }));
  await db.query(
    `update budget_expenses set spent_on=$3::date, category=$4, sub_category=$5, amount=$6, gst_input=$7, payment_mode=$8, paid_by=$9, repaid=$10, tds=$11, cc_spend=$12, invoice_added=$13, note=$14 where id=$1 and event_id=$2`,
    [id, e.id, ...expenseFields(formData)]
  );
  redirect(back(e, { notice: 'Expense saved.' }));
}

export async function deleteExpense(formData) {
  const { e } = await budgetEvent(formData);
  const id = str(formData, 'id');
  if (isUuid(id)) await db.query('delete from budget_expenses where id = $1 and event_id = $2', [id, e.id]);
  redirect(back(e, { notice: 'Expense removed.' }));
}
