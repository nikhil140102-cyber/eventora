// An event can be held at more than one venue. The rows in event_venues are the list; events.venue keeps the same names joined with "; "
// so every place that shows the venue as one line of text (emails, the desk, the event header) keeps working without knowing about the list.

export const MAX_VENUES = 10;
export const VENUE_JOIN = '; ';

// Venue names from a form or a list: trimmed, empty ones dropped, the same name only once, at most MAX_VENUES, each at most 200 characters.
export function cleanVenues(list) {
  const out = [];
  const seen = new Set();
  for (const raw of Array.isArray(list) ? list : []) {
    const name = String(raw ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);
    const key = name.toLowerCase();
    if (!name || seen.has(key)) continue;
    seen.add(key);
    out.push(name);
    if (out.length >= MAX_VENUES) break;
  }
  return out;
}

export const joinVenues = (names) => cleanVenues(names).join(VENUE_JOIN);

// The venues of an event, in order. An event saved before there was a list has only the text in events.venue, which counts as one venue.
export async function venuesOf(q, event) {
  const rows = await q.rows('select name from event_venues where event_id = $1 order by position, created_at', [event.id]);
  if (rows.length) return rows.map((r) => r.name);
  const one = String(event.venue ?? '').trim();
  return one ? [one] : [];
}

// Replaces the list of an event. Call inside the same transaction that saves events.venue.
export async function saveVenues(q, eventId, names) {
  const list = cleanVenues(names);
  await q.query('delete from event_venues where event_id = $1', [eventId]);
  for (let i = 0; i < list.length; i++) {
    await q.query('insert into event_venues (event_id, position, name) values ($1,$2,$3)', [eventId, i, list[i]]);
  }
  return list;
}

// Copies the list of one event to another (Duplicate this event).
export async function copyVenues(q, fromId, toId) {
  await q.query(
    'insert into event_venues (event_id, position, name) select $2, position, name from event_venues where event_id = $1 order by position',
    [fromId, toId]
  );
}
