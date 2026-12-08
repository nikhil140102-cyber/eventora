// Amounts typed in a form, and how they are shown. Not a 'use server' file on purpose.

// "12,500", "Rs 12500.5", "₹ 1,200" -> 12500.5 (null when empty or not a number). Never negative, rounded to paise.
export function money(v) {
  const t = String(v ?? '').replace(/[^0-9.]/g, '');
  if (!t) return null;
  const n = Number(t);
  if (!Number.isFinite(n)) return null;
  return Math.min(Math.round(n * 100) / 100, 99999999999);
}
export const money0 = (v) => money(v) ?? 0;

// 1234567.5 -> "12,34,567.50" (Indian grouping); whole amounts have no decimals.
export function inr(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return '';
  return n.toLocaleString('en-IN', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 });
}
export const rupees = (v) => (v == null || v === '' ? '' : `₹${inr(v)}`);

// Whole number of days as 'YYYY-MM-DD' or null.
export const dateOrNull = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v ?? '')) ? v : null);
