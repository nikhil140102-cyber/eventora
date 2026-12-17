// The Bin for deleted events. "Delete event" moves an event here instead of removing it: nobody sees it any more (not the team, not guests),
// but it can be restored with everything in it for BIN_DAYS days. After that it is removed for good, by the daily job (and whenever the Events page is opened).

import { audit } from './audit.js';
import { db } from './db.js';

export const BIN_DAYS = 30;

// Whole days left before an event in the Bin is removed for good (never below 0).
export function binDaysLeft(deletedAt, now = Date.now()) {
  if (!deletedAt) return BIN_DAYS;
  const left = new Date(deletedAt).getTime() + BIN_DAYS * 86400e3 - now;
  return Math.max(0, Math.ceil(left / 86400e3));
}

// Removes every event that has been in the Bin for more than BIN_DAYS days, with everything attached to it. Returns how many were removed.
export async function purgeBin() {
  const gone = await db.rows(
    `delete from events where deleted_at is not null and deleted_at < now() - ($1::int * interval '1 day') returning id, slug, title`,
    [BIN_DAYS]
  );
  for (const e of gone) await audit(db, null, 'event.purged', 'event', e.id, { slug: e.slug, title: e.title, reason: `${BIN_DAYS} days in the Bin` });
  return gone.length;
}
