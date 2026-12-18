// Bulk editing: tick several rows of a table, choose what to change, and it changes for all of them at once.
// Used by the Guests, Hosts, Contacts and Itinerary tables. This file only holds plain helpers (it is not a 'use server' file);
// each table has its own action that checks its own permission and decides which fields may be changed.
import { db } from './db.js';
import { isUuid } from './format.js';

export const BULK_MAX = 500;

// The ticked rows: the ids from the form, only real ids, each once, at most BULK_MAX.
export function bulkIds(formData, name = 'ids') {
  const seen = new Set();
  for (const v of formData.getAll(name)) {
    const s = String(v).trim();
    if (isUuid(s)) seen.add(s);
    if (seen.size >= BULK_MAX) break;
  }
  return [...seen];
}

// Sets the given columns on the ticked rows of one event. `table` and the column names are fixed words chosen by the calling action
// (never typed by a person); the values go in as parameters. `changes` is [[column, value], ...]. Returns how many rows changed.
export async function bulkSet(table, eventId, ids, changes, { also = '', where = '' } = {}) {
  if (!ids.length || !changes.length) return 0;
  const sets = changes.map(([col], i) => `${col} = $${i + 3}`).join(', ');
  const rows = await db.rows(
    `update ${table} set ${sets}${also ? `, ${also}` : ''} where event_id = $1 and id = any($2::uuid[])${where ? ` and ${where}` : ''} returning id`,
    [eventId, ids, ...changes.map(([, v]) => v)]
  );
  return rows.length;
}

export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
