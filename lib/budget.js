// Budget helpers. Not a 'use server' file on purpose.

// The item list of the manager's "Estimate Budget" sheet.
export const STANDARD_BUDGET_LINES = [
  'Photographer', 'Cab Service', 'Venue', 'Hotel Rooms', 'Liquor', 'Welcome Staff', 'Emcee', 'Give Away', 'Carry Bag',
  'Flex Branding & AV', 'Printing', 'Stationery', 'Event Manager Hotel Stay', 'Event Manager Flight', 'Event Manager Travelling', 'Event Manager Food',
];
export const PAYMENT_MODES = ['CC', 'Cash/UPI', 'Bank Transfer', 'Cheque', 'Other'];

const n = (v) => Number(v) || 0;
const r2 = (v) => Math.round(v * 100) / 100;

// Totals for the Budget tab. lines and expenses are database rows; eventBudget is what the client pays.
// Net cost takes the GST that can be claimed back (GST with input) off the amount spent; gross profit is the event budget less the net cost.
export function budgetSummary(lines, expenses, eventBudget) {
  const immediate = r2(lines.reduce((s, l) => s + n(l.immediate), 0));
  const later = r2(lines.reduce((s, l) => s + n(l.later), 0));
  const spent = r2(expenses.reduce((s, x) => s + n(x.amount), 0));
  const gst = r2(expenses.reduce((s, x) => s + n(x.gst_input), 0));
  const tds = r2(expenses.reduce((s, x) => s + n(x.tds), 0));
  const net = r2(spent - gst);
  const budget = r2(n(eventBudget));
  return { immediate, later, estimate: r2(immediate + later), spent, gst, tds, net, budget, profit: r2(budget - net), missingInvoices: expenses.filter((x) => !x.invoice_added).length };
}

// Spent per category next to the estimate for the same item (matched on the name, ignoring case), like the sheet's pivot.
export function categoryPivot(lines, expenses) {
  const map = new Map();
  const key = (s) => String(s || '').trim().toLowerCase();
  const slot = (name) => {
    const k = key(name) || '(no category)';
    if (!map.has(k)) map.set(k, { name: String(name || '').trim() || '(no category)', estimate: 0, spent: 0 });
    return map.get(k);
  };
  for (const l of lines) slot(l.item).estimate += n(l.immediate) + n(l.later);
  for (const x of expenses) slot(x.category).spent += n(x.amount);
  return [...map.values()].map((c) => ({ ...c, estimate: r2(c.estimate), spent: r2(c.spent), left: r2(c.estimate - c.spent) })).sort((a, b) => b.spent - a.spent || a.name.localeCompare(b.name));
}

// Who paid, how much, how much has been paid back and what is still to be paid back. Company card spends and blank names are the company's own.
export function paidBySummary(expenses) {
  const map = new Map();
  for (const x of expenses) {
    const name = x.cc_spend ? 'Company card' : String(x.paid_by || '').trim() || 'Not recorded';
    const row = map.get(name) || { name, paid: 0, repaid: 0 };
    row.paid += n(x.amount);
    row.repaid += n(x.repaid);
    map.set(name, row);
  }
  return [...map.values()].map((p) => ({ ...p, paid: r2(p.paid), repaid: r2(p.repaid), owed: p.name === 'Company card' ? 0 : r2(p.paid - p.repaid) })).sort((a, b) => b.paid - a.paid);
}
