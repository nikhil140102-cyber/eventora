import Link from 'next/link';
import Dash from '@/components/Dash.js';
import { Alert, Badge, PageHead } from '@/components/ui.js';
import { inviteUser } from '@/app/actions/admin.js';
import { guard } from '@/lib/guard.js';
import { userRoles } from '@/lib/permissions.js';
import { db } from '@/lib/db.js';
import { VISIBLE_ROLES } from '@/lib/catalog.js';
import { fmt } from '@/lib/format.js';

export const dynamic = 'force-dynamic';

export default async function UsersPage({ searchParams }) {
  const sp = await searchParams;
  const me = await guard('user.manage');
  const myRoles = await userRoles(me.id);
  const iAmSuper = myRoles.some((r) => r.key === 'super_admin');
  const iAmOwner = iAmSuper || myRoles.some((r) => r.key === 'owner');
  const q = String(sp.q || '').trim();
  const view = ['team', 'attendees'].includes(sp.view) ? sp.view : 'all';
  const roles = await db.rows('select * from roles order by name');
  const events = await db.rows('select id, title from events order by starts_at nulls last');
  const users = await db.rows(
    `select u.id, u.full_name, u.email, u.company, u.status, u.last_login_at,
            coalesce((select json_agg(json_build_object('role', r.name, 'event', e.title) order by r.name)
                        from memberships m join roles r on r.id = m.role_id left join events e on e.id = m.event_id
                       where m.user_id = u.id and r.key <> 'attendee'), '[]'::json) as team_roles,
            (select count(*)::int from registrations g where g.user_id = u.id) as registrations
       from users u
      where ($1 = '' or u.full_name ilike $2 or u.email ilike $2 or u.company ilike $2)
      order by u.created_at`,
    [q, `%${q}%`]
  );
  const shown = users.filter((u) => (view === 'team' ? u.team_roles.length > 0 : view === 'attendees' ? u.team_roles.length === 0 : true));
  const tab = (v, label) => <Link className={`tab${view === v ? ' act' : ''}`} href={`/admin/users?${new URLSearchParams({ ...(q ? { q } : {}), ...(v !== 'all' ? { view: v } : {}) })}`}>{label}</Link>;

  return (
    <Dash active="users">
      <PageHead title="Users" sub="Team members and attendees. Open a person to edit their details and roles.">
        <Link className="btn secondary small" href="/admin/roles">Roles & access</Link>
      </PageHead>
      <Alert error={sp.error} notice={sp.notice} />

      <details className="card">
        <summary style={{ cursor: 'pointer', fontWeight: 700 }}>+ Add a team member or give someone a role</summary>
        <form action={inviteUser} style={{ marginTop: 12 }}>
          <p className="muted small">New people get an email with a temporary password, or set one here and tell them yourself. Existing people just get the extra role.</p>
          <div className="form-grid">
            <div><label htmlFor="u_name">Full name</label><input id="u_name" name="full_name" required /></div>
            <div><label htmlFor="u_email">Email</label><input id="u_email" name="email" type="email" required /></div>
            <div><label htmlFor="u_role">Role</label><select id="u_role" name="role" required>{roles.filter((r) => VISIBLE_ROLES.includes(r.key) && r.key !== 'attendee' && (iAmOwner || r.key !== 'admin') && (iAmSuper || r.key !== 'super_admin')).map((r) => <option key={r.id} value={r.key}>{r.name} ({r.scope === 'event' ? 'one event' : 'organisation'})</option>)}</select></div>
            <div><label htmlFor="u_pw">Password (optional)</label><input id="u_pw" name="password" type="text" minLength={8} autoComplete="off" placeholder="Leave empty to email a temporary one" /></div>
            <div><label htmlFor="u_event">Event (for one-event roles)</label><select id="u_event" name="event_id" defaultValue=""><option value="">–</option>{events.map((e) => <option key={e.id} value={e.id}>{e.title}</option>)}</select></div>
          </div>
          <button>Add person</button>
        </form>
      </details>

      <nav className="tabs">{tab('all', `All (${users.length})`)}{tab('team', 'Team')}{tab('attendees', 'Attendees')}</nav>
      <div className="card tight">
        <form className="toolbar" method="get">
          <input className="search" name="q" defaultValue={q} placeholder="Search name, email or company" />
          {view !== 'all' ? <input type="hidden" name="view" value={view} /> : null}
          <button className="secondary small" style={{ marginTop: 0 }}>Search</button>
        </form>
        <table className="tbl-pad sticky-first wide-tbl">
          <thead><tr><th>Person</th><th>Company</th><th>Roles</th><th>Events</th><th>Status</th><th>Last login</th><th /></tr></thead>
          <tbody>{shown.map((u) => (
            <tr key={u.id}>
              <td><Link href={`/admin/users/${u.id}`}><b>{u.full_name || u.email}</b></Link><div className="muted small">{u.email}</div></td>
              <td className="muted">{u.company}</td>
              <td>{u.team_roles.length ? u.team_roles.map((m, i) => <span key={i} style={{ marginRight: 4 }}><Badge tone="indigo">{m.role}{m.event ? ` · ${m.event}` : ''}</Badge></span>) : <span className="muted small">Attendee</span>}</td>
              <td>{u.registrations}</td><td><Badge>{u.status}</Badge></td>
              <td className="muted small nowrap">{u.last_login_at ? fmt(u.last_login_at) : 'Never'}</td>
              <td><Link className="btn small secondary" href={`/admin/users/${u.id}`}>Edit</Link></td>
            </tr>
          ))}</tbody>
        </table>
        {shown.length === 0 ? <div className="empty">No one matches.</div> : null}
      </div>
    </Dash>
  );
}
