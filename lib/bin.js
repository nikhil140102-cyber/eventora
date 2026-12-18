// The Bin for deleted events. "Delete event" moves an event here instead of removing it: nobody sees it any more (not the team, not guests),
// but it can be restored with everything in it for a number of days. After that it is removed for good, by the daily job (and whenever the Events page is opened).
// The number of days is a Platform setting (bin_days, 30 unless the Super Admin changed it).

import { audit } from './audit.js';
import { db } from './db.js';
import { getSetting } from './settings.js';

export const BIN_DAYS = 30; // the default, used when the setting is missing or not a sensible number

// The days an event stays in the Bin, from the Platform setting (1 to 365).
export async function binDays() {
  const n = Number(await getSetting('bin_days'));
  return Number.isInteger(n) && n >= 1 && n <= 365 ? n : BIN_DAYS;
}

// Whole days left before an event in the Bin is removed for good (never below 0).
export function binDaysLeft(deletedAt, days = BIN_DAYS, now = Date.now()) {
  if (!deletedAt) return days;
  const left = new Date(deletedAt).getTime() + days * 86400e3 - now;
  return Math.max(0, Math.ceil(left / 86400e3));
}

// Removes every event that has been in the Bin for more than the set number of days, with everything attached to it. Returns how many were removed.
export async function purgeBin() {
  const days = await binDays();
  const gone = await db.rows(
    `delete from events where deleted_at is not null and deleted_at < now() - ($1::int * interval '1 day') returning id, slug, title`,
    [days]
  );
  for (const e of gone) await audit(db, null, 'event.purged', 'event', e.id, { slug: e.slug, title: e.title, reason: `${days} days in the Bin` });
  return gone.length;
}
