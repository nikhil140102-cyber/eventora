import Link from 'next/link';
import Dash from '@/components/Dash.js';
import { Alert, Badge, BarChart, PageHead, Progress, Stat } from '@/components/ui.js';
import { guard } from '@/lib/guard.js';
import { can, clientFilter, clientFilterNoPlatform, userPermissions, userRoles } from '@/lib/permissions.js';
import { getSettings } from '@/lib/settings.js';
import { auditInClientsSql } from '@/lib/clients.js';
import { db } from '@/lib/db.js';
import { fmt } from '@/lib/format.js';

export const dynamic = 'force-dynamic';

const ACTION_TEXT = {
  'registration.created': 'registered someone',
  'registration.updated': 'edited a registration',
  'registration.removed': 'removed a registration',
  'registration.checked_in': 'checked someone in',
  'registration.exported': 'exported registrations',
  'itinerary.exported': 'downloaded the itinerary',
  'event.created': 'created an event',
  'event.updated': 'edited an event',
  'event.deleted': 'deleted an event',
  'poll.created': 'created a poll',
  'poll.open': 'opened a poll',
  'poll.closed': 'closed a poll',
  'poll.draft': 'moved a poll back to draft',
  'poll.deleted': 'deleted a poll',
  'feedback.submitted': 'sent feedback',
  'user.invited': 'added a team member',
  'user.updated': 'edited a user',
  'user.login_resent': 'resent a login',
  'user.password_changed': 'changed their password',
  'user.password_set': 'set a password',
  'user.disabled': 'deactivated a user',
  'user.enabled': 'activated a user',
  'membership.added': 'added a role',
  'membership.removed': 'removed a role',
  'roles.permissions_saved': 'changed role permissions',
  'role.created': 'created a role',
  'role.deleted': 'deleted a role',
  'email_template.updated': 'edited an email template',
};

export default async function AdminHome({ searchParams }) {
  const sp = await searchParams;
  const user = await guard('event.edit', null);
  const perms = await userPermissions(user.id);

  // Everything on this page is limited to the client(s) the person works for. A Super Admin sees every client.
  const scope = await clientFilter(user.id);
  const events = await db.rows(
    `select d.*, p.stages, p.tasks, p.done_tasks from v_event_dashboard d join v_event_plan p on p.event_id = d.event_id join events ev on ev.id = d.event_id
      where ev.deleted_at is null and ($1::uuid[] is null or ev.client_id = any($1::uuid[])) order by d.starts_at nulls last`,
    [scope]
  );
  const total = (k) => events.reduce((n, e) => n + (e[k] || 0), 0);
  const fb = await db.one(
    `select round(avg(s.avg_rating)::numeric, 1) as avg, coalesce(sum(s.answers),0)::int as n from v_feedback_summary s join events ev on ev.id = s.event_id
      where ev.deleted_at is null and s.kind = 'rating' and s.answers > 0 and ($1::uuid[] is null or ev.client_id = any($1::uuid[]))`,
    [scope]
  );
  const missingEmail = (await db.one(
    `select count(*)::int as n from guests g join events ev on ev.id = g.event_id where ev.deleted_at is null and g.email = '' and ($1::uuid[] is null or ev.client_id = any($1::uuid[]))`,
    [scope]
  )).n;

  // Last 14 days of sign-ups, with zeros for quiet days.
  const daily = await db.rows(
    `select d::date as day, coalesce(sum(v.n),0)::int as n
       from generate_series((now() at time zone 'Asia/Kolkata')::date - 13, (now() at time zone 'Asia/Kolkata')::date, interval '1 day') d
       left join (select vd.day, vd.n from v_registrations_daily vd join events ev on ev.id = vd.event_id where ev.deleted_at is null and ($1::uuid[] is null or ev.client_id = any($1::uuid[]))) v on v.day = d::date group by d order by d`,
    [scope]
  );
  const chart = daily.map((d) => {
    const dt = new Date(d.day);
    const label = String(dt.getUTCDate());
    return { label, value: d.n, title: `${dt.toLocaleDateString('en-IN', { timeZone: 'UTC', day: 'numeric', month: 'short' })}: ${d.n}` };
  });
  const week = daily.slice(-7).reduce((n, d) => n + d.n, 0);

  const attention = [];
  if (total('waitlisted')) attention.push([`${total('waitlisted')} ${total('waitlisted') === 1 ? 'person is' : 'people are'} waitlisted`, 'amber', events.find((e) => e.waitlisted)?.slug, 'registrations', 'Review']);
  for (const e of events.filter((x) => x.status === 'draft')) attention.push([`${e.title} is still a draft`, 'grey', e.slug, '', 'Open']);
  if (missingEmail) attention.push([`${missingEmail} ${missingEmail === 1 ? 'guest has' : 'guests have'} no email`, 'red', events[0]?.slug, 'guests', 'Fix']);
  for (const e of events.filter((x) => x.open_polls > 0)) attention.push([`A poll is live in ${e.title}`, 'green', e.slug, 'polls', 'View']);

  // The same rule as the Audit log: an Admin does not see what a Super Admin did unless the Super Admin allows it in Platform settings.
  const myKeys = perms.has('audit.view') ? (await userRoles(user.id)).map((r) => r.key) : [];
  const hideSuper = !myKeys.includes('super_admin') && (await getSettings()).audit_show_super !== '1';
  const actWhere = [];
  const actArgs = [];
  const actScope = await clientFilterNoPlatform(user.id);
  if (actScope !== null) { actArgs.push(actScope); actWhere.push(auditInClientsSql(actArgs.length)); }
  if (hideSuper) actWhere.push(`not exists (select 1 from memberships sm join roles sr on sr.id = sm.role_id where sm.user_id = a.actor_id and sr.key = 'super_admin')`);
  const activity = perms.has('audit.view')
    ? await db.rows(`select a.action, a.created_at, u.full_name, u.email from audit_log a left join users u on u.id = a.actor_id
        ${actWhere.length ? `where ${actWhere.join(' and ')}` : ''}
        order by a.created_at desc limit 7`, actArgs)
    : [];
  const canCreate = await can(user.id, 'event.create');

  return (
    <Dash active="overview">
      <PageHead title={`Hello, ${(user.full_name || 'there').split(' ')[0]}`} sub="Everything across your events at a glance.">
        {canCreate ? <Link className="btn" href="/admin/events#new" style={{ marginTop: 0 }}>+ New event</Link> : null}
      </PageHead>
      <Alert error={sp.error} notice={sp.notice} />

      <div className="grid stats">
        <Stat value={total('registrations')} label="Registrations" note={`+${week} this week`} />
        <Stat value={total('attended')} label="Checked in" />
        <Stat value={total('waitlisted')} label="Pending review" tone={total('waitlisted') ? 'amber' : undefined} note={total('waitlisted') ? 'Needs a decision' : null} />
        <Stat value={`${total('done_tasks')}/${total('tasks')}`} label="Plan tasks done" />
      </div>

      <div className="grid wide-narrow">
        <div className="card flat"><h2>Registrations per day</h2><p className="sub">Last 14 days, all events. Hover a bar for the count.</p><BarChart data={chart} /></div>
        <div className="card flat"><h2>Needs attention</h2><p className="sub">Quick wins</p>
          {attention.length === 0 ? <p className="muted">All clear.</p> : attention.slice(0, 6).map(([text, tone, slug, tab, cta], i) => (
            <div key={i} className="act-row"><div style={{ flex: 1 }}>{text}</div>
              <Link href={`/admin/events/${slug}${tab ? `/${tab}` : ''}`}><Badge tone={tone}>{cta}</Badge></Link></div>
          ))}
        </div>
      </div>

      <div className="grid wide-narrow">
        <div className="card tight flat">
          <div className="toolbar"><b>Events</b></div>
          <table className="tbl-pad">
            <thead><tr><th>Event</th><th>Status</th><th>Date</th><th>Registered</th><th>Plan</th><th /></tr></thead>
            <tbody>{events.map((e) => (
              <tr key={e.event_id}><td><Link href={`/admin/events/${e.slug}`}><b>{e.title}</b></Link></td><td><Badge>{e.status}</Badge></td><td className="muted">{e.starts_at ? fmt(e.starts_at) : '—'}</td>
                <td>{e.registrations}</td><td>{e.tasks ? <Progress value={e.done_tasks} max={e.tasks} /> : <span className="muted small">No plan</span>}</td>
                <td><Link className="btn small secondary" href={`/admin/events/${e.slug}/plan`}>Plan</Link></td></tr>
            ))}</tbody>
          </table>
        </div>
        {perms.has('audit.view') ? (
          <div className="card flat"><h2>Recent activity</h2><p className="sub">From the audit log</p>
            {activity.map((a, i) => (
              <div key={i} className="act-row"><span className="dot" /><div style={{ flex: 1 }}><b>{a.full_name || a.email || 'System'}</b> {ACTION_TEXT[a.action] || a.action}<div className="muted small">{fmt(a.created_at)}</div></div></div>
            ))}
            <p style={{ marginTop: 8 }}><Link href="/admin/audit" className="small">Open the full audit log →</Link></p>
          </div>
        ) : <div />}
      </div>
    </Dash>
  );
}
