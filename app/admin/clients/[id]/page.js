import Link from 'next/link';
import { notFound } from 'next/navigation';
import Dash from '@/components/Dash.js';
import { Alert, Badge, PageHead, Stat } from '@/components/ui.js';
import { addClientAdmin, deleteClient, removeClientMember, setClientStatus, updateClient } from '@/app/actions/clients.js';
import { guardPlatform } from '@/lib/guard.js';
import { db } from '@/lib/db.js';
import { fmt, isUuid } from '@/lib/format.js';

export const dynamic = 'force-dynamic';

export default async function ClientDetail({ params, searchParams }) {
  const { id } = await params;
  const sp = await searchParams;
  await guardPlatform();
  if (!isUuid(id)) notFound();
  const c = await db.one('select * from clients where id = $1', [id]);
  if (!c) notFound();
  const [members, events] = await Promise.all([
    db.rows(
      `select u.id, u.full_name, u.email, u.status, u.last_login_at,
              coalesce((select json_agg(json_build_object('name', r.name, 'key', r.key, 'event', e.title) order by r.name)
                          from memberships m join roles r on r.id = m.role_id left join events e on e.id = m.event_id
                         where m.user_id = u.id and r.key <> 'attendee'), '[]'::json) as roles
         from client_members cm join users u on u.id = cm.user_id
        where cm.client_id = $1 order by u.created_at`,
      [id]
    ),
    db.rows(
      `select e.id, e.slug, e.title, e.status, e.starts_at, (select count(*)::int from registrations r where r.event_id = e.id) as registrations
         from events e where e.client_id = $1 order by e.starts_at nulls last`,
      [id]
    ),
  ]);
  const admins = members.filter((m) => m.roles.some((r) => r.key === 'admin' && !r.event));
  const team = members.filter((m) => !admins.includes(m));
  const row = (m) => (
    <tr key={m.id}>
      <td><Link href={`/admin/users/${m.id}`}><b>{m.full_name || m.email}</b></Link><div className="muted small">{m.email}</div></td>
      <td>{m.roles.map((r, i) => <span key={i} style={{ marginRight: 4 }}><Badge tone="indigo">{r.name}{r.event ? ` · ${r.event}` : ''}</Badge></span>)}</td>
      <td><Badge>{m.status}</Badge></td>
      <td className="muted small nowrap">{m.last_login_at ? fmt(m.last_login_at) : 'Never'}</td>
      <td><form action={removeClientMember}><input type="hidden" name="client_id" value={c.id} /><input type="hidden" name="user_id" value={m.id} /><button className="small danger" style={{ marginTop: 0 }}>Remove</button></form></td>
    </tr>
  );
  return (
    <Dash active="clients">
      <PageHead crumb={<><Link href="/admin/clients">Clients</Link> / {c.name}</>} title={<>{c.name} <Badge tone={c.status === 'active' ? 'green' : 'grey'}>{c.status}</Badge>{c.is_default ? <> <Badge tone="grey">Default</Badge></> : null}</>} sub="This client's admins, team and events. Nothing here is visible to any other client." />
      <Alert error={sp.error} notice={sp.notice} />

      <div className="grid stats">
        <Stat value={admins.length} label="Admins" />
        <Stat value={team.length} label="Team members" />
        <Stat value={events.length} label="Events" />
        <Stat value={events.reduce((n, e) => n + e.registrations, 0)} label="Registrations" />
      </div>

      <div className="card tight">
        <div className="toolbar"><b>Admins</b><span className="muted small">An admin runs this client's events and adds its team. They see only this client.</span></div>
        {admins.length ? <table className="tbl-pad"><thead><tr><th>Person</th><th>Roles</th><th>Status</th><th>Last login</th><th /></tr></thead><tbody>{admins.map(row)}</tbody></table> : <div className="empty">No admin assigned yet. Add one below.</div>}
        <form action={addClientAdmin} style={{ padding: '4px 16px 16px' }}>
          <input type="hidden" name="client_id" value={c.id} />
          <p className="muted small" style={{ marginBottom: 6 }}>New people get an email with a temporary password, or set one here and tell them yourself. Someone who already has an account is just added to this client.</p>
          <div className="form-grid">
            <div><label htmlFor="a_name">Full name</label><input id="a_name" name="full_name" /></div>
            <div><label htmlFor="a_email">Email</label><input id="a_email" name="email" type="email" required /></div>
            <div><label htmlFor="a_pw">Password (optional)</label><input id="a_pw" name="password" type="text" minLength={8} autoComplete="off" placeholder="Leave empty to email a temporary one" /></div>
          </div>
          <button>Assign admin</button>
        </form>
      </div>

      {team.length ? (
        <div className="card tight">
          <div className="toolbar"><b>Team ({team.length})</b><span className="muted small">Added by this client's admins. Each person belongs to this client only.</span></div>
          <table className="tbl-pad"><thead><tr><th>Person</th><th>Roles</th><th>Status</th><th>Last login</th><th /></tr></thead><tbody>{team.map(row)}</tbody></table>
        </div>
      ) : null}

      <div className="card tight">
        <div className="toolbar"><b>Events ({events.length})</b></div>
        {events.length ? <table className="tbl-pad"><thead><tr><th>Event</th><th>Status</th><th>Date</th><th>Registered</th></tr></thead>
          <tbody>{events.map((e) => <tr key={e.id}><td><Link href={`/admin/events/${e.slug}`}><b>{e.title}</b></Link></td><td><Badge>{e.status}</Badge></td><td className="muted">{e.starts_at ? fmt(e.starts_at) : '–'}</td><td>{e.registrations}</td></tr>)}</tbody></table> : <div className="empty">No events yet. The client's admin creates them.</div>}
      </div>

      <div className="grid even">
        <form action={updateClient} className="card flat">
          <h2>Client details</h2>
          <input type="hidden" name="id" value={c.id} />
          <div className="form-grid">
            <div><label htmlFor="d_name">Name</label><input id="d_name" name="name" defaultValue={c.name} required maxLength={120} /></div>
            <div><label htmlFor="d_contact">Contact person</label><input id="d_contact" name="contact_name" defaultValue={c.contact_name} maxLength={120} /></div>
            <div><label htmlFor="d_email">Contact email</label><input id="d_email" name="contact_email" type="email" defaultValue={c.contact_email} /></div>
            <div><label htmlFor="d_notes">Notes</label><input id="d_notes" name="notes" defaultValue={c.notes} maxLength={2000} /></div>
          </div>
          <button>Save</button>
        </form>
        <div className="card flat">
          <h2>Archive or delete</h2>
          <p className="muted small">Archiving hides this client from its admins and team; every event and guest stays safe, and you can restore it any time.</p>
          <form action={setClientStatus}><input type="hidden" name="id" value={c.id} /><input type="hidden" name="status" value={c.status === 'active' ? 'archived' : 'active'} />
            <button className={c.status === 'active' ? 'secondary' : ''}>{c.status === 'active' ? 'Archive client' : 'Restore client'}</button></form>
          {!c.is_default && events.length === 0 ? (
            <form action={deleteClient} style={{ marginTop: 10 }}><input type="hidden" name="id" value={c.id} /><button className="danger">Delete client</button><p className="muted small">Only possible while the client has no events.</p></form>
          ) : null}
        </div>
      </div>
    </Dash>
  );
}
