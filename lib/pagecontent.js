// Speakers, cards and questions (FAQs) on the public page. Each block only appears on the page when it has something in it.
// Not a 'use server' file: nothing here is callable from the browser.

export const MAX_SPEAKERS = 24;
export const MAX_CARD_ROWS = 6; // two cards to a row
export const MAX_FAQS = 20;
export const MAX_SPEAKER_BYTES = 2 * 1024 * 1024;
export const SPEAKER_MIN_PX = 120;
export const MAX_CARD_IMAGE_BYTES = 2 * 1024 * 1024;
export const CARD_IMAGE_MIN_W = 300;
export const CARD_IMAGE_MIN_H = 150;
export const MAX_TAGLINES = 3;
export const TAGLINE_MAX = 120;

export const clean = (v, max) => String(v ?? '').replace(/\r\n/g, '\n').trim().slice(0, max);
export const cleanLine = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

export const initials = (name) => String(name || '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('') || '?';

// The taglines under the title: up to three non-empty lines.
export const taglinesOf = (text) => String(text ?? '').split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, MAX_TAGLINES);

// Links on a speaker card. Each one must be https; the three social ones must also point at that site, so a link pasted in the wrong box is caught.
export const SPEAKER_LINKS = [
  { key: 'linkedin_url', field: 'linkedin', label: 'LinkedIn', hosts: ['linkedin.com', 'lnkd.in'], hint: 'https://www.linkedin.com/in/name' },
  { key: 'x_url', field: 'x', label: 'X', hosts: ['x.com', 'twitter.com'], hint: 'https://x.com/name' },
  { key: 'instagram_url', field: 'instagram', label: 'Instagram', hosts: ['instagram.com', 'instagr.am'], hint: 'https://www.instagram.com/name' },
  { key: 'website_url', field: 'website', label: 'Website', hosts: null, hint: 'https://www.example.com' },
];

// { value } when the link is fine (or empty), { error } with a sentence for the manager when it is not. "www.site.com" gets https:// in front.
export function cleanLink(raw, spec) {
  let v = String(raw ?? '').trim().slice(0, 300);
  if (!v) return { value: '' };
  if (!/^[a-z][a-z0-9+.-]*:/i.test(v) && /^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(v)) v = `https://${v}`;
  if (!/^https:\/\/[^\s]+$/i.test(v)) return { error: `The ${spec.label} link must start with https://` };
  let host = '';
  try { host = new URL(v).hostname.toLowerCase(); } catch { return { error: `The ${spec.label} link is not a valid address.` }; }
  if (spec.hosts && !spec.hosts.some((h) => host === h || host.endsWith(`.${h}`))) return { error: `The ${spec.label} link should be an address on ${spec.hosts[0]}.` };
  return { value: v };
}

const TLD = '(com|co\\.[a-z]{2}|com\\.[a-z]{2}|[a-z]{2})';
const GOOGLE_HOST = new RegExp(`^(www\\.)?google\\.${TLD}$`);
const GOOGLE_MAPS_HOST = new RegExp(`^maps\\.google\\.${TLD}$`);

// A Google Maps link for the venue: https, on a Google Maps address or one of its short links.
export function cleanMapLink(raw) {
  const v = String(raw ?? '').trim().slice(0, 600);
  if (!v) return { value: '' };
  let u;
  try { u = new URL(v); } catch { return { error: 'Please paste the link you copy from Google Maps (it starts with https://).' }; }
  if (u.protocol !== 'https:') return { error: 'The map link must start with https://' };
  const h = u.hostname.toLowerCase();
  const ok = h === 'maps.app.goo.gl' || h === 'g.co' || h === 'g.page' || (h === 'goo.gl' && u.pathname.startsWith('/maps'))
    || GOOGLE_MAPS_HOST.test(h) || (GOOGLE_HOST.test(h) && u.pathname.startsWith('/maps'));
  if (!ok) return { error: 'That is not a Google Maps link. Open the place in Google Maps, press Share, and paste the link here.' };
  return { value: u.toString() };
}

/* ---- editor (the manager's view) ---- */
export const loadSpeakers = (q, eventId) =>
  q.rows(`select id, position, name, role, bio, show_image, (image_data is not null) as has_image, image_at, linkedin_url, x_url, instagram_url, website_url from event_speakers where event_id = $1 order by position, created_at`, [eventId]);
export const loadCards = (q, eventId) =>
  q.rows('select id, position, title, body, show_image, (image_data is not null) as has_image, image_at from event_cards where event_id = $1 order by position, created_at', [eventId]);
export const loadFaqs = (q, eventId) => q.rows('select id, position, question, answer from event_faqs where event_id = $1 order by position, created_at', [eventId]);

// Cards come in pairs: [[a, b], [c, d], ...]. A stray odd card (it cannot normally happen) is left out.
export const cardRows = (cards) => {
  const rows = [];
  for (let i = 0; i + 1 < cards.length; i += 2) rows.push([cards[i], cards[i + 1]]);
  return rows;
};

/* ---- the public page ---- */
export async function publicContent(q, eventId) {
  const [speakers, cards, faqs, head] = await Promise.all([loadSpeakers(q, eventId), loadCards(q, eventId), loadFaqs(q, eventId), q.one('select cards_heading from events where id = $1', [eventId])]);
  return {
    cardsHeading: String(head?.cards_heading ?? '').trim(),
    speakers: speakers.filter((s) => s.name),
    cards: cardRows(cards).filter(([a, b]) => a.title && b.title).flat(),
    faqs: faqs.filter((f) => f.question && f.answer),
  };
}

// Duplicate an event: taglines, the cards heading, the map link, speakers (with their photos and links), cards (with their pictures) and questions come along.
export async function copyPageContent(q, fromId, toId) {
  await q.query('update events t set taglines = s.taglines, cards_heading = s.cards_heading, map_url = s.map_url from events s where s.id = $1 and t.id = $2', [fromId, toId]);
  await q.query(
    `insert into event_speakers (event_id, position, name, role, bio, show_image, image_mime, image_data, image_at, linkedin_url, x_url, instagram_url, website_url)
     select $2, position, name, role, bio, show_image, image_mime, image_data, image_at, linkedin_url, x_url, instagram_url, website_url from event_speakers where event_id = $1`, [fromId, toId]);
  await q.query(
    `insert into event_cards (event_id, position, title, body, show_image, image_mime, image_data, image_at)
     select $2, position, title, body, show_image, image_mime, image_data, image_at from event_cards where event_id = $1`, [fromId, toId]);
  await q.query('insert into event_faqs (event_id, position, question, answer) select $2, position, question, answer from event_faqs where event_id = $1', [fromId, toId]);
}
