// Reminders for the bell and the pop-up, on every board (admin, client, staff, vendor, reception, photographer and the attendee portal).
//  - Tasks: due-date reminders for the plan and the checklist (both are tasks with a due date). A task that is not finished gives two reminders:
//    "1 day left" on the day before its due date and "Last day" on the due date itself.
//  - Everything else is scheduled by the event itself: the event starting tomorrow and today (for its attendees, guests, hosts and team), a person's own
//    flight, cab pick-up or hotel check-in, the meals of the day, and the ID document that is still missing in the last days before the event.
//  - Requests: the team is told of a new request from a guest or a client, and the person who asked is told when it is approved or declined.
// Nothing is stored for the reminders: they are worked out every time, using each event's own time zone for "today".
// The only thing stored is which reminders a person has already seen (tables notification_seen for tasks and reminder_seen for the rest).
import { db } from '@/lib/db.js';
import { eventScope } from '@/lib/permissions.js';
import { eventFeatures } from '@/lib/features.js';
import { taskVisible } from '@/lib/plan.js';
import { fmtTime } from '@/lib/format.js';

export const REMINDER_LABEL = { d0: 'Last day', d1: '1 day left' };
const MAX_ITEMS = 200;

const dayNo = (ymd) => Date.UTC(Number(ymd.slice(0, 4)), Number(ymd.slice(5, 7)) - 1, Number(ymd.slice(8, 10))) / 86400000;

// Today's date (YYYY-MM-DD) in a time zone. A wrong zone name falls back to India time instead of failing the page.
export function todayInZone(tz, now = new Date()) {
  for (const z of [tz || 'Asia/Kolkata', 'Asia/Kolkata']) {
    try { return now.toLocaleDateString('en-CA', { timeZone: z }); } catch { /* try the next one */ }
  }
  return now.toISOString().slice(0, 10);
}

const hrefFor = (slug, source) => {
  const s = String(source || '');
  return s.startsWith('checklist') ? `/admin/events/${slug}/checklist${['checklist_pre', 'checklist_day', 'checklist_post'].includes(s) ? `?phase=${s.slice(10)}` : ''}` : `/admin/events/${slug}/plan`;
};

// The reminders a person has today: every open task of an event they manage the plan of, and every open task assigned to them,
// that is due today (Last day) or tomorrow (1 day left). Events that are closed, archived or deleted give none, and neither do tasks of a
// module that is switched off for the event (they are hidden in the plan too).
// Returns [{ key, id, kind, label, dueOn, title, stage, eventTitle, slug, href, seen }], last-day ones first.
async function taskReminders(userId, now) {
  const scope = await eventScope(userId, 'plan.manage');
  const all = scope === 'all';
  const ids = all ? [] : scope;
  const rows = await db.rows(
    `select t.id, t.title, t.due_on::text as due_on, t.module, t.assignee_id, t.event_id, s.name as stage, s.source,
            e.slug, e.title as event_title, e.timezone
       from event_tasks t
       join event_stages s on s.id = t.stage_id
       join events e on e.id = t.event_id
      where e.deleted_at is null and e.status in ('draft','open')
        and not t.done and t.status not in ('done','not_required')
        and t.due_on between current_date - 2 and current_date + 3
        and (t.assignee_id = $1 or $2::boolean or t.event_id = any($3::uuid[]))
      order by t.due_on, e.title, s.position, t.position`,
    [userId, all, ids]
  );
  if (!rows.length) return [];
  const manages = (eventId) => all || ids.some((x) => String(x) === String(eventId));
  const featureCache = new Map();
  const items = [];
  for (const r of rows) {
    const days = dayNo(r.due_on) - dayNo(todayInZone(r.timezone, now));
    if (days !== 0 && days !== 1) continue;
    if (r.module) {
      if (!featureCache.has(r.event_id)) featureCache.set(r.event_id, await eventFeatures(r.event_id));
      if (!taskVisible(r, featureCache.get(r.event_id))) continue;
    }
    const kind = days === 0 ? 'd0' : 'd1';
    items.push({
      key: `${r.id}:${kind}:${r.due_on}`, id: r.id, type: 'task', kind, label: REMINDER_LABEL[kind], dueOn: r.due_on, title: r.title, stage: r.stage,
      eventTitle: r.event_title, slug: r.slug, href: manages(r.event_id) ? hrefFor(r.slug, r.source) : null, seen: false,
    });
  }
  if (!items.length) return [];
  const seen = await db.rows(
    `select task_id::text || ':' || kind || ':' || due_on::text as key from notification_seen where user_id = $1 and task_id = any($2::uuid[])`,
    [userId, [...new Set(items.map((i) => i.id))]]
  );
  const done = new Set(seen.map((x) => x.key));
  for (const i of items) i.seen = done.has(i.key);
  return items;
}

// ---------------------------------------------------------------------------------------------------------------------------------------
// Reminders scheduled by the event itself.

// Where each kind of team member lands for an event: the first board whose permission covers the event.
const BOARDS = [
  ['event.edit', (slug) => `/admin/events/${slug}`],
  ['report.view', (slug) => `/client/${slug}`],
  ['vendor.view', (slug) => `/vendor/${slug}`],
  ['reception.desk', (slug) => `/reception/${slug}`],
  ['dashboard.view', (slug) => `/staff/${slug}`],
];
const SOON = "interval '4 days'";

const clock = (d, tz) => { try { return fmtTime(d, tz || 'Asia/Kolkata'); } catch { return fmtTime(d); } };
const dayOf = (d, tz) => todayInZone(tz, new Date(d));
const daysFrom = (d, tz, now) => dayNo(dayOf(d, tz)) - dayNo(todayInZone(tz, now));
const addDays = (ymd, n) => new Date(dayNo(ymd) * 86400000 + n * 86400000).toISOString().slice(0, 10);
const longDay = (ymd) => new Date(`${ymd}T00:00:00Z`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });

async function otherReminders(userId, now) {
  const me = await db.one('select lower(email) as email from users where id = $1', [userId]);
  if (!me) return [];
  const [regs, myGuests, ...scopes] = await Promise.all([
    db.rows(`select event_id from registrations where user_id = $1 and status in ('confirmed','attended')`, [userId]),
    db.rows(`select id, event_id from guests where (email <> '' and lower(email) = $1) or registration_id in (select id from registrations where user_id = $2)`, [me.email, userId]),
    ...BOARDS.map(([perm]) => eventScope(userId, perm)),
  ]);
  const attendeeIds = new Set([...regs.map((r) => String(r.event_id)), ...myGuests.map((g) => String(g.event_id))]);
  const teamAll = scopes.some((sc) => sc === 'all');
  const teamIds = new Set(scopes.flatMap((sc) => (sc === 'all' ? [] : sc.map(String))));
  if (!attendeeIds.size && !teamAll && !teamIds.size) return [];
  const events = await db.rows(
    `select id, slug, title, timezone, starts_at, ends_at, venue, status from events
      where deleted_at is null and status in ('draft','open','closed') and starts_at is not null
        and coalesce(ends_at, starts_at) >= now() - interval '1 day' and starts_at < now() + ${SOON}
        and ($1::boolean or id = any($2::uuid[]) or id = any($3::uuid[]))`,
    [teamAll, [...teamIds], [...attendeeIds]]
  );
  const items = [];
  const eventOf = new Map(events.map((e) => [String(e.id), e]));
  const boardHref = (e) => {
    for (let i = 0; i < BOARDS.length; i++) if (scopes[i] === 'all' || scopes[i].some((x) => String(x) === String(e.id))) return BOARDS[i][1](e.slug);
    return attendeeIds.has(String(e.id)) ? `/portal/${e.slug}` : null;
  };
  const isTeam = (e) => teamAll || teamIds.has(String(e.id));
  const push = (o) => items.push({ id: o.ref, type: o.type, kind: o.kind, label: o.label, dueOn: o.on, title: o.title, stage: '', sub: o.sub, eventTitle: o.e.title, slug: o.e.slug, href: o.href ?? null, seen: false, key: `${o.ref}:${o.kind}:${o.on}` });
  const when = (days) => (days === 0 ? ['d0', 'Today'] : ['d1', 'Tomorrow']);

  // 1. The event itself, for everyone who is part of it.
  for (const e of events) {
    // A draft event is not announced to guests: only its team gets the reminder.
    if (e.status === 'draft' && !isTeam(e)) continue;
    if (!isTeam(e) && !attendeeIds.has(String(e.id))) continue;
    const days = daysFrom(e.starts_at, e.timezone, now);
    if (days !== 0 && days !== 1) continue;
    const [kind, label] = when(days);
    push({ ref: `ev:${e.id}`, type: 'event', kind, label, on: dayOf(e.starts_at, e.timezone), e, href: boardHref(e),
      title: `${e.title} ${days === 0 ? 'starts today' : 'starts tomorrow'}`, sub: [clock(e.starts_at, e.timezone), e.venue].filter(Boolean).join(' · ') });
  }

  // The rest is for the person as an attendee, guest or host of an event that is open or closed.
  const mine = [...attendeeIds].filter((id) => eventOf.has(id) && eventOf.get(id).status !== 'draft');
  const myGuestIds = myGuests.map((g) => g.id);
  if (mine.length) {
    const featureCache = new Map();
    const has = async (eventId, key) => {
      if (!featureCache.has(eventId)) featureCache.set(eventId, await eventFeatures(eventId));
      return featureCache.get(eventId).has(key);
    };
    const [trips, meals, missing] = await Promise.all([
      // 2. Their own flights, cab pick-ups and hotel check-ins.
      db.rows(
        `select b.id, b.kind, b.status, b.provider, b.from_place, b.to_place, b.starts_at, b.event_id from travel_bookings b
          where b.event_id = any($1::uuid[]) and b.kind in ('flight','hotel','cab') and b.status in ('booked','changed','delayed')
            and b.starts_at >= now() - interval '1 day' and b.starts_at < now() + ${SOON}
            and (b.user_id = $2 or b.guest_id = any($3::uuid[]))
          order by b.starts_at`,
        [mine, userId, myGuestIds]
      ),
      // 3. The meals of today: for everyone, or for them in particular.
      db.rows(
        `select m.id, m.meal, m.place, m.starts_at, m.day_no, m.event_id from event_meals m
          where m.event_id = any($1::uuid[]) and (m.starts_at is null or (m.starts_at >= now() - interval '1 day' and m.starts_at < now() + interval '2 days'))
            and (m.guest_id is null or m.guest_id = any($2::uuid[]))
          order by m.day_no, m.position
          limit 300`,
        [mine, myGuestIds]
      ),
      // 4. Their ID document, while none is uploaded.
      myGuestIds.length ? db.rows(`select g.event_id from guests g where g.id = any($1::uuid[]) and not exists (select 1 from guest_documents d where d.guest_id = g.id)`, [myGuestIds]) : [],
    ]);
    for (const b of trips) {
      const e = eventOf.get(String(b.event_id));
      const days = daysFrom(b.starts_at, e.timezone, now);
      if (days !== 0 && days !== 1) continue;
      const [kind, label] = when(days);
      const route = b.from_place || b.to_place ? ` ${b.from_place || '...'} to ${b.to_place || '...'}` : '';
      const name = b.kind === 'flight' ? `Flight${route}` : b.kind === 'cab' ? 'Cab pick-up' : 'Hotel check-in';
      push({ ref: `tr:${b.id}`, type: 'trip', kind, label, on: dayOf(b.starts_at, e.timezone), e, href: `/portal/${e.slug}/trip`,
        title: `${name}${b.status === 'booked' ? '' : ` (${b.status})`}`, sub: [clock(b.starts_at, e.timezone), b.provider, e.title].filter(Boolean).join(' · ') });
    }
    let nMeals = 0;
    for (const m of meals) {
      const e = eventOf.get(String(m.event_id));
      if (!e || nMeals >= 12) continue;
      // A meal is planned for a date; one with only a day number falls on that day of the event.
      const mealDay = m.starts_at ? dayOf(m.starts_at, e.timezone) : addDays(dayOf(e.starts_at, e.timezone), Math.max(0, (Number(m.day_no) || 1) - 1));
      const today = todayInZone(e.timezone, now);
      if (mealDay !== today || !(await has(e.id, 'meals'))) continue;
      nMeals++;
      push({ ref: `ml:${m.id}`, type: 'meal', kind: 'd0', label: 'Today', on: today, e, href: `/portal/${e.slug}/meals`,
        title: `${m.meal} today`, sub: [m.place, e.title].filter(Boolean).join(' · ') });
    }
    const docEvents = new Set(missing.map((g) => String(g.event_id)));
    for (const id of docEvents) {
      const e = eventOf.get(id);
      if (!e || e.status === 'draft' || !attendeeIds.has(id)) continue;
      const days = daysFrom(e.starts_at, e.timezone, now);
      if (days < 0 || days > 3 || !(await has(e.id, 'documents'))) continue;
      push({ ref: `doc:${e.id}`, type: 'document', kind: days === 0 ? 'd0' : 'd1', label: days === 0 ? 'Today' : days === 1 ? '1 day left' : `${days} days left`, on: todayInZone(e.timezone, now), e,
        href: `/portal/${e.slug}/documents`, title: 'Upload your ID document', sub: `${e.title} starts ${longDay(dayOf(e.starts_at, e.timezone))}. The hotel needs it for check-in.` });
    }
  }
  if (!items.length) return [];
  const seen = await db.rows(`select ref || ':' || kind || ':' || on_date::text as key from reminder_seen where user_id = $1 and ref = any($2::text[])`, [userId, [...new Set(items.map((i) => i.id))]]);
  const done = new Set(seen.map((x) => x.key));
  for (const i of items) i.seen = done.has(i.key);
  return items;
}

// ---------------------------------------------------------------------------------------------------------------------------------------
// Requests (a guest or a client asking the team for a cab, a hotel or anything else).
// The team sees each request that is still waiting for an answer; the person who asked sees each answer. Both for 7 days, the same time the
// "seen" marks are kept, so nothing comes back as new again.
const REQ_WORD = { cab: 'cab ', hotel: 'hotel ', flight: 'flight ', meals: 'food ', other: '' };
const ASKED = { cab: 'a cab', hotel: 'a hotel', flight: 'a flight', meals: 'food', other: 'something' };
const short = (t, n = 90) => { const x = String(t ?? '').replace(/\s+/g, ' ').trim(); return x.length > n ? `${x.slice(0, n - 1)}…` : x; };

async function requestReminders(userId) {
  const scope = await eventScope(userId, 'request.manage');
  const all = scope === 'all';
  const ids = all ? [] : scope;
  const [team, mine] = await Promise.all([
    all || ids.length
      ? db.rows(
          `select r.id, r.kind, r.details, r.source, to_char(r.created_at at time zone 'UTC', 'YYYY-MM-DD') as on_date, e.slug, e.title as event_title, u.full_name as who
             from event_requests r join events e on e.id = r.event_id join users u on u.id = r.user_id
            where r.status = 'pending' and e.deleted_at is null and r.created_at > now() - interval '7 days'
              and ($1::boolean or r.event_id = any($2::uuid[])) and r.user_id <> $3
            order by r.created_at desc limit 30`,
          [all, ids, userId]
        )
      : [],
    db.rows(
      `select r.id, r.kind, r.status, r.reply, r.source, to_char(r.decided_at at time zone 'UTC', 'YYYY-MM-DD') as on_date, e.slug, e.title as event_title
         from event_requests r join events e on e.id = r.event_id
        where r.user_id = $1 and r.status in ('approved','declined') and r.decided_at > now() - interval '7 days' and e.deleted_at is null
        order by r.decided_at desc limit 30`,
      [userId]
    ),
  ]);
  const items = [];
  for (const r of team) {
    items.push({
      key: `req:${r.id}:d0:${r.on_date}`, id: `req:${r.id}`, type: 'request', kind: 'd0', label: 'New request', dueOn: r.on_date,
      title: `${r.who || 'Someone'} asked for ${ASKED[r.kind] || 'something'}`,
      sub: [short(r.details), r.event_title].filter(Boolean).join(' · '), stage: '', eventTitle: r.event_title, slug: r.slug, href: `/admin/events/${r.slug}/requests`, seen: false,
    });
  }
  for (const r of mine) {
    const ok = r.status === 'approved';
    items.push({
      key: `req:${r.id}:d1:${r.on_date}`, id: `req:${r.id}`, type: 'request', kind: 'd1', label: ok ? 'Approved' : 'Declined', dueOn: r.on_date,
      title: `Your ${REQ_WORD[r.kind] || ''}request was ${ok ? 'approved' : 'declined'}`.replace(/\s+/g, ' '),
      sub: [r.reply ? short(r.reply) : '', r.event_title].filter(Boolean).join(' · '), stage: '', eventTitle: r.event_title, slug: r.slug,
      href: r.source === 'client' ? `/client/${r.slug}` : `/portal/${r.slug}/requests`, seen: false,
    });
  }
  if (!items.length) return [];
  const seen = await db.rows(`select ref || ':' || kind || ':' || on_date::text as key from reminder_seen where user_id = $1 and ref = any($2::text[])`, [userId, [...new Set(items.map((i) => i.id))]]);
  const done = new Set(seen.map((x) => x.key));
  for (const i of items) i.seen = done.has(i.key);
  return items;
}

// The reminders a person has today, whatever board they are on: last-day ones first.
// Returns [{ key, id, type ('task' | 'event' | 'trip' | 'meal' | 'document' | 'request'), kind ('d0' today | 'd1' soon), label, dueOn, title, sub, stage, eventTitle, slug, href, seen }].
export async function remindersFor(userId, { now = new Date() } = {}) {
  const [tasks, others, requests] = await Promise.all([
    taskReminders(userId, now),
    otherReminders(userId, now).catch(() => []),
    requestReminders(userId).catch(() => []),
  ]);
  const items = [...tasks, ...others, ...requests];
  items.sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'd0' ? -1 : 1));
  return items.slice(0, MAX_ITEMS);
}

// Marks reminders as seen. `keys` are the keys from remindersFor; anything that is not a reminder this person has right now is ignored.
export async function markSeen(userId, keys, { now = new Date() } = {}) {
  const want = new Set((Array.isArray(keys) ? keys : []).map(String));
  if (!want.size) return 0;
  const mine = (await remindersFor(userId, { now })).filter((i) => !i.seen && want.has(i.key));
  if (!mine.length) return 0;
  const tasks = mine.filter((i) => i.type === 'task');
  const rest = mine.filter((i) => i.type !== 'task');
  if (tasks.length) {
    await db.query(
      `insert into notification_seen (user_id, task_id, kind, due_on)
       select $1, x.task_id, x.kind, x.due_on from unnest($2::uuid[], $3::text[], $4::date[]) as x(task_id, kind, due_on)
       on conflict do nothing`,
      [userId, tasks.map((i) => i.id), tasks.map((i) => i.kind), tasks.map((i) => i.dueOn)]
    );
  }
  if (rest.length) {
    await db.query(
      `insert into reminder_seen (user_id, ref, kind, on_date)
       select $1, x.ref, x.kind, x.on_date from unnest($2::text[], $3::text[], $4::date[]) as x(ref, kind, on_date)
       on conflict do nothing`,
      [userId, rest.map((i) => i.id), rest.map((i) => i.kind), rest.map((i) => i.dueOn)]
    );
  }
  // Old entries are of no use once their day has passed.
  await db.query(`delete from notification_seen where user_id = $1 and due_on < current_date - 7`, [userId]);
  await db.query(`delete from reminder_seen where user_id = $1 and on_date < current_date - 7`, [userId]);
  return mine.length;
}
