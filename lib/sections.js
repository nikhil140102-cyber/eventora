// Description sections of the public page. Every event has a "Session" section (empty at first, so it is not shown until someone writes in it),
// and the team can add as many others as they like (about the venue, who it is for, what to bring...). The public page shows the ones that have text.

export const SESSION_TITLE = 'Session';
export const MAX_SECTIONS = 12;
export const TITLE_MAX = 80;
export const BODY_MAX = 5000;

export const cleanTitle = (v) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, TITLE_MAX);
export const cleanBody = (v) => String(v ?? '').replace(/\r\n/g, '\n').trim().slice(0, BODY_MAX);

// Makes sure the event has its Session section (first in the list). Safe to call every time the editor opens.
export async function ensureSections(q, eventId) {
  await q.query(
    `insert into event_sections (event_id, kind, position, title, body)
     select $1, 'session', 0, $2, '' where not exists (select 1 from event_sections where event_id = $1 and kind = 'session')`,
    [eventId, SESSION_TITLE]
  );
}

export const loadSections = (q, eventId) =>
  q.rows('select id, kind, position, title, body from event_sections where event_id = $1 order by position, created_at', [eventId]);

// What the public page shows: the sections that have some text.
export async function publicSections(q, eventId) {
  return (await loadSections(q, eventId)).filter((s) => String(s.body).trim() && String(s.title).trim());
}

// Duplicate this event: the sections and their text come along.
export async function copySections(q, fromId, toId) {
  await q.query(
    'insert into event_sections (event_id, kind, position, title, body) select $2, kind, position, title, body from event_sections where event_id = $1 order by position',
    [fromId, toId]
  );
}
