// Due-date reminders for the plan and the checklist (both are tasks with a due date).
// A task that is not finished gives two reminders: "1 day left" on the day before its due date and "Last day" on the due date itself.
// Nothing is stored for the reminders: they are worked out from the tasks every time, using each event's own time zone for "today".
// The only thing stored is which reminders a person has already seen (table notification_seen).
import { db } from '@/lib/db.js';
import { eventScope } from '@/lib/permissions.js';
import { eventFeatures } from '@/lib/features.js';
import { taskVisible } from '@/lib/plan.js';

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
export async function remindersFor(userId, { now = new Date() } = {}) {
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
      key: `${r.id}:${kind}:${r.due_on}`, id: r.id, kind, label: REMINDER_LABEL[kind], dueOn: r.due_on, title: r.title, stage: r.stage,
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
  items.sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'd0' ? -1 : 1));
  return items.slice(0, MAX_ITEMS);
}

// Marks reminders as seen. `keys` are the keys from remindersFor; anything that is not a reminder this person has right now is ignored.
export async function markSeen(userId, keys, { now = new Date() } = {}) {
  const want = new Set((Array.isArray(keys) ? keys : []).map(String));
  if (!want.size) return 0;
  const mine = (await remindersFor(userId, { now })).filter((i) => !i.seen && want.has(i.key));
  if (!mine.length) return 0;
  await db.query(
    `insert into notification_seen (user_id, task_id, kind, due_on)
     select $1, x.task_id, x.kind, x.due_on from unnest($2::uuid[], $3::text[], $4::date[]) as x(task_id, kind, due_on)
     on conflict do nothing`,
    [userId, mine.map((i) => i.id), mine.map((i) => i.kind), mine.map((i) => i.dueOn)]
  );
  // Old entries are of no use once their due date has passed.
  await db.query(`delete from notification_seen where user_id = $1 and due_on < current_date - 7`, [userId]);
  return mine.length;
}
