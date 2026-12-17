import { db } from './db.js';

export const PAGE_SIZE = 50;

// One row per email address, built from every registration and every guest-list entry across all events.
// Cancelled and rejected registrations are left out. Guests without an email cannot be contacted, so they are left out too.
const PEOPLE = `
  with raw as (
    select lower(u.email) as k, u.email, u.full_name, u.phone, u.company, u.job_title, 'registered'::text as src,
           e.id as event_id, e.slug, e.title, e.starts_at, r.status, r.created_at
      from registrations r
      join users u on u.id = r.user_id
      join events e on e.id = r.event_id
     where e.deleted_at is null and r.status not in ('cancelled', 'rejected')
    union all
    select lower(btrim(g.email)), btrim(g.email), g.full_name, nullif(btrim(g.phone), ''), g.company, null::text, 'guest'::text,
           e.id, e.slug, e.title, e.starts_at, g.status, g.created_at
      from guests g
      join events e on e.id = g.event_id
     where e.deleted_at is null and btrim(g.email) <> '' and g.registration_id is null
  ), people as (
    select k as email_key,
           (array_agg(email order by created_at desc))[1] as email,
           (array_agg(full_name order by (src = 'registered') desc, created_at desc) filter (where btrim(full_name) <> ''))[1] as full_name,
           (array_agg(phone order by created_at desc) filter (where coalesce(btrim(phone), '') <> ''))[1] as phone,
           (array_agg(company order by created_at desc) filter (where coalesce(btrim(company), '') <> ''))[1] as company,
           (array_agg(job_title order by created_at desc) filter (where coalesce(btrim(job_title), '') <> ''))[1] as job_title,
           bool_or(src = 'registered') as registered,
           bool_or(src = 'guest') as guest,
           count(distinct event_id)::int as events,
           (count(*) filter (where status = 'attended'))::int as attended,
           max(starts_at) as last_event_at,
           min(created_at) as first_seen,
           array_agg(distinct slug) as slugs,
           string_agg(distinct title, ' · ') as titles
      from raw
     group by k
  ), full_people as (
    select p.*, coalesce(c.do_not_contact, false) as do_not_contact
      from people p left join contact_preferences c on c.email = p.email_key
  )
`;

const pick = (v, allowed, fallback) => (allowed.includes(v) ? v : fallback);
const one = (v) => String(Array.isArray(v) ? v[0] : v ?? '').trim();

// Reads the filter from the query string (page and CSV export use the same rules).
export function parseFilters(sp = {}) {
  const page = Math.max(1, parseInt(one(sp.page), 10) || 1);
  return {
    q: one(sp.q).slice(0, 100),
    event: one(sp.event).slice(0, 120),
    source: pick(one(sp.source), ['registered', 'guest', 'both'], ''),
    attended: pick(one(sp.attended), ['yes', 'never'], ''),
    contact: pick(one(sp.contact), ['ok', 'dnc', 'all'], 'ok'),
    page,
  };
}

function where(f) {
  const cond = [];
  const params = [];
  const add = (sql, v) => {
    params.push(v);
    cond.push(sql.replaceAll('$$', () => '$' + params.length));
  };
  if (f.q) add(`(coalesce(full_name, '') ilike $$ or email ilike $$ or coalesce(company, '') ilike $$)`, `%${f.q.replace(/[%_\\]/g, (c) => '\\' + c)}%`);
  if (f.event) add(`$$ = any(slugs)`, f.event);
  if (f.source === 'registered') cond.push('registered');
  if (f.source === 'guest') cond.push('guest');
  if (f.source === 'both') cond.push('registered and guest');
  if (f.attended === 'yes') cond.push('attended > 0');
  if (f.attended === 'never') cond.push('attended = 0');
  if (f.contact === 'ok') cond.push('not do_not_contact');
  if (f.contact === 'dnc') cond.push('do_not_contact');
  return { sql: cond.length ? `where ${cond.join(' and ')}` : '', params };
}

// A page of people (or all of them with limit = null, for the CSV).
export async function findPeople(f, limit = PAGE_SIZE) {
  const w = where(f);
  const total = (await db.one(`${PEOPLE} select count(*)::int as n from full_people ${w.sql}`, w.params)).n;
  const params = [...w.params];
  let tail = '';
  if (limit) {
    params.push(limit, (f.page - 1) * limit);
    tail = `limit $${params.length - 1} offset $${params.length}`;
  }
  const rows = await db.rows(
    `${PEOPLE} select * from full_people ${w.sql} order by lower(coalesce(full_name, '')), email ${tail}`,
    params
  );
  return { rows, total };
}

// Headline numbers for the top of the page (not affected by the filter).
export async function peopleStats() {
  const s = await db.one(
    `${PEOPLE} select count(*)::int as total,
            (count(*) filter (where registered))::int as registered,
            (count(*) filter (where guest and not registered))::int as guests_only,
            (count(*) filter (where attended > 0))::int as attended,
            (count(*) filter (where do_not_contact))::int as dnc
       from full_people`
  );
  const noEmail = await db.one(`select count(*)::int as n from guests where btrim(email) = ''`);
  return { ...s, noEmail: noEmail.n };
}
