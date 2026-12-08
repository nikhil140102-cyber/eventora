// Reading the "how will it be held" fields from a form. Kept out of the "use server" action files on purpose.

import { formatOf } from './format.js';
import { httpUrl } from './eventtools.js';

const text = (formData, key) => String(formData.get(key) ?? '').trim();

// Returns { format, venue, online_url } or { error }.
export function formatFields(formData) {
  const format = formatOf(text(formData, 'format'));
  const venue = text(formData, 'venue').slice(0, 200);
  const raw = text(formData, 'online_url');
  let link = '';
  if (raw) {
    link = httpUrl(raw) || '';
    if (!link && format !== 'offline') return { error: 'Please enter the online link starting with https:// (or leave it empty for now).' };
  }
  return { format, venue, online_url: format === 'offline' ? '' : link };
}

// A web address for a new event, made from its title. Adds -2, -3... when the address is taken.
export async function uniqueSlug(q, orgId, title, slugify) {
  const base = slugify(title).slice(0, 60).replace(/-+$/, '') || 'event';
  const taken = new Set(
    (await q.rows(`select slug from events where org_id = $1 and (slug = $2 or slug like $2 || '-%')`, [orgId, base])).map((r) => r.slug)
  );
  if (!taken.has(base)) return base;
  for (let i = 2; i < 1000; i++) if (!taken.has(`${base}-${i}`)) return `${base}-${i}`;
  return `${base}-${Date.now()}`;
}
