// Requests: a guest or a client asks the event team for something (a cab, a hotel, a flight, food, anything else) and the team answers.
// This file holds the wording and the reads. The writes are in app/actions/requests.js.
import { db } from '@/lib/db.js';

export const REQUEST_KINDS = [
  { key: 'cab', label: 'Cab' },
  { key: 'hotel', label: 'Hotel or stay' },
  { key: 'flight', label: 'Flight' },
  { key: 'meals', label: 'Food or meals' },
  { key: 'other', label: 'Something else' },
];
export const kindLabel = (k) => (REQUEST_KINDS.find((x) => x.key === k) || REQUEST_KINDS[REQUEST_KINDS.length - 1]).label;
export const REQUEST_STATUS = { pending: 'Waiting for the team', approved: 'Approved', declined: 'Declined', cancelled: 'Cancelled' };
export const statusLabel = (s) => REQUEST_STATUS[s] || s;
// How many open requests one person may have for one event at a time, so nobody floods the team by accident.
export const MAX_PENDING = 10;
export const MAX_DETAILS = 1000;

// One person's own requests for an event, newest first.
export async function myRequests(eventId, userId) {
  return db.rows(
    `select r.id, r.kind, r.details, r.needed_on::text as needed_on, r.status, r.reply, r.created_at, r.decided_at, r.source
       from event_requests r where r.event_id = $1 and r.user_id = $2 order by r.created_at desc, r.id limit 100`,
    [eventId, userId]
  );
}

// Every request of an event for the team, with who asked. Open ones first.
export async function eventRequests(eventId) {
  return db.rows(
    `select r.id, r.kind, r.details, r.needed_on::text as needed_on, r.status, r.reply, r.created_at, r.decided_at, r.source, r.user_id,
            u.full_name as who, u.email, u.company, d.full_name as decided_by_name
       from event_requests r
       join users u on u.id = r.user_id
       left join users d on d.id = r.decided_by
      where r.event_id = $1
      order by (r.status = 'pending') desc, r.created_at desc, r.id
      limit 500`,
    [eventId]
  );
}

export async function pendingCount(eventId) {
  return (await db.one(`select count(*)::int as n from event_requests where event_id = $1 and status = 'pending'`, [eventId]))?.n || 0;
}
