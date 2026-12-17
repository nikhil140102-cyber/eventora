// Speakers, cards and questions (FAQs) on the public page. Each block only appears on the page when it has something in it.
// Not a 'use server' file: nothing here is callable from the browser.

export const MAX_SPEAKERS = 24;
export const MAX_CARD_ROWS = 6; // two cards to a row
export const MAX_FAQS = 20;
export const MAX_SPEAKER_BYTES = 2 * 1024 * 1024;
export const SPEAKER_MIN_PX = 120;

export const clean = (v, max) => String(v ?? '').replace(/\r\n/g, '\n').trim().slice(0, max);
export const cleanLine = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

export const initials = (name) => String(name || '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('') || '?';

/* ---- editor (the manager's view) ---- */
export const loadSpeakers = (q, eventId) =>
  q.rows(`select id, position, name, role, bio, show_image, (image_data is not null) as has_image, image_at from event_speakers where event_id = $1 order by position, created_at`, [eventId]);
export const loadCards = (q, eventId) => q.rows('select id, position, title, body from event_cards where event_id = $1 order by position, created_at', [eventId]);
export const loadFaqs = (q, eventId) => q.rows('select id, position, question, answer from event_faqs where event_id = $1 order by position, created_at', [eventId]);

// Cards come in pairs: [[a, b], [c, d], ...]. A stray odd card (it cannot normally happen) is left out.
export const cardRows = (cards) => {
  const rows = [];
  for (let i = 0; i + 1 < cards.length; i += 2) rows.push([cards[i], cards[i + 1]]);
  return rows;
};

/* ---- the public page ---- */
export async function publicContent(q, eventId) {
  const [speakers, cards, faqs] = await Promise.all([loadSpeakers(q, eventId), loadCards(q, eventId), loadFaqs(q, eventId)]);
  return {
    speakers: speakers.filter((s) => s.name),
    cards: cardRows(cards).filter(([a, b]) => a.title && b.title).flat(),
    faqs: faqs.filter((f) => f.question && f.answer),
  };
}

// Duplicate an event: speakers (with their photos), cards and questions come along.
export async function copyPageContent(q, fromId, toId) {
  await q.query(
    `insert into event_speakers (event_id, position, name, role, bio, show_image, image_mime, image_data, image_at)
     select $2, position, name, role, bio, show_image, image_mime, image_data, image_at from event_speakers where event_id = $1`, [fromId, toId]);
  await q.query('insert into event_cards (event_id, position, title, body) select $2, position, title, body from event_cards where event_id = $1', [fromId, toId]);
  await q.query('insert into event_faqs (event_id, position, question, answer) select $2, position, question, answer from event_faqs where event_id = $1', [fromId, toId]);
}
