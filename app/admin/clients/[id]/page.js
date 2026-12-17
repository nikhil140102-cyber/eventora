import Link from 'next/link';
import { notFound } from 'next/navigation';
import Dash from '@/components/Dash.js';
import { Alert, Badge, PageHead, Stat } from '@/components/ui.js';
import { addClientAdmin, assignClientPerson, deleteClient, moveEventToClient, removeClientMember, setClientStatus, updateClient } from '@/app/actions/clients.js';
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
  const [members, events, others, available] = await Promise.all([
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
         from events e where e.client_id = $1 and e.deleted_at is null order by e.starts_at nulls last`,
      [id]
    ),
    db.rows(
      `select e.id, e.title, e.status, e.starts_at, c.name as client_name
         from events e join clients c on c.id = e.client_id
        where e.client_id <> $1 and e.deleted_at is null order by c.is_default desc, c.name, e.starts_at nulls last, e.title`,
      [id]
    ),
    db.rows(
      `select u.id, u.full_name, u.email,
              (select string_agg(distinct r.name, ', ') from memberships m join roles r on r.id = m.role_id where m.user_id = u.id and r.key <> 'attendee') as roles,
              (select string_agg(c2.name, ', ' order by c2.name) from client_members x join clients c2 on c2.id = x.client_id where x.user_id = u.id) as clients
         from users u
        where u.status <> 'disabled'
          and exists (select 1 from memberships m join roles r on r.id = m.role_id where m.user_id = u.id and r.key <> 'attendee')
          and not exists (select 1 from memberships m join roles r on r.id = m.role_id where m.user_id = u.id and r.key = 'super_admin')
          and not exists (select 1 from client_members x where x.user_id = u.id and x.client_id = $1)
        order by lower(coalesce(nullif(u.full_name, ''), u.email))`,
      [id]
    ),
  ]);
  const byClient = others.reduce((m, e) => ((m[e.client_name] ||= []).push(e), m), {});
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

      {c.status === 'active' ? (
        <div className="card flat">
          <h2>Assign someone who already exists</h2>
          {available.length === 0 ? <p className="muted small">Everyone who has a team role is already in {c.name}. Create new people above or on the Users page.</p> : (
            <form action={assignClientPerson}>
              <input type="hidden" name="client_id" value={c.id} />
              <p className="muted small" style={{ marginBottom: 6 }}>Choose a person who already has an account. As an <b>Admin</b> they run {c.name}&apos;s events and add its team. As a <b>team member</b> they keep the roles they already have, which then reach {c.name}&apos;s events. A person can work for several clients; someone in more than one is managed by you only.</p>
              <div className="form-grid">
                <div className="span-2"><label htmlFor="as_user">Person</label>
                  <select id="as_user" name="user_id" required defaultValue="">
                    <option value="" disabled>Choose a person…</option>
                    {available.map((u) => <option key={u.id} value={u.id}>{u.full_name || u.email} · {u.email} · {u.roles}{u.clients ? ` · now in ${u.clients}` : ''}</option>)}
                  </select></div>
              </div>
              <div className="row" style={{ gap: 8, marginTop: 8 }}>
                <button name="as" value="admin" style={{ marginTop: 0 }}>Make an Admin of {c.name}</button>
                <button name="as" value="team" className="secondary" style={{ marginTop: 0 }}>Add as a team member</button>
              </div>
            </form>
          )}
        </div>
      ) : null}

      {team.length ? (
        <div className="card tight">
          <div className="toolbar"><b>Team ({team.length})</b><span className="muted small">Added by this client's admins. Each person belongs to this client only.</span></div>
          <table className="tbl-pad"><thead><tr><th>Person</th><th>Roles</th><th>Status</th><th>Last login</th><th /></tr></thead><tbody>{team.map(row)}</tbody></table>
        </div>
      ) : null}

      <div className="card tight">
        <div className="toolbar"><b>Events ({events.length})</b><span className="muted small">Only {c.name}'s admins and team (and you) can open these.</span></div>
        {events.length ? <table className="tbl-pad"><thead><tr><th>Event</th><th>Status</th><th>Date</th><th>Registered</th></tr></thead>
          <tbody>{events.map((e) => <tr key={e.id}><td><Link href={`/admin/events/${e.slug}`}><b>{e.title}</b></Link></td><td><Badge>{e.status}</Badge></td><td className="muted">{e.starts_at ? fmt(e.starts_at) : '–'}</td><td>{e.registrations}</td></tr>)}</tbody></table>
          : <div className="empty">No events in {c.name} yet. Add events that already exist with the button below, or create a new one from <Link href="/admin/events">Events</Link> and choose this client. {c.name}'s admin can also create their own.</div>}
        {c.status !== 'active' ? <p className="muted small" style={{ padding: '0 16px 16px' }}>{c.name} is archived. Restore it first to add events.</p> : (
          <details open={events.length === 0} style={{ padding: '0 16px 16px' }}>
            <summary style={{ cursor: 'pointer', fontWeight: 700 }}>+ Add existing events to {c.name}</summary>
            {others.length === 0 ? <p className="muted small">Every event already belongs to {c.name}.</p> : (
              <form action={moveEventToClient} style={{ marginTop: 10 }}>
                <input type="hidden" name="client_id" value={c.id} /><input type="hidden" name="back" value="client" />
                <p className="muted small" style={{ marginBottom: 8 }}>Tick the events that belong to {c.name}. Each one moves with its guests, registrations and emails. The client it comes from stops seeing it straight away, and so does the team that worked on it there.</p>
                {Object.entries(byClient).map(([name, list]) => (
                  <fieldset key={name} style={{ border: '1px solid var(--line, #e5e7eb)', borderRadius: 10, margin: '0 0 10px', padding: '8px 12px' }}>
                    <legend className="muted small" style={{ padding: '0 6px' }}>Now in {name}</legend>
                    {list.map((e) => (
                      <label key={e.id} style={{ display: 'flex', gap: 10, alignItems: 'center', fontWeight: 400, margin: '6px 0' }}>
                        <input type="checkbox" name="event_id" value={e.id} style={{ width: 'auto', margin: 0 }} />
                        <span><b>{e.title}</b> <span className="muted small">{e.starts_at ? fmt(e.starts_at) : 'Date to be announced'} · {e.status}</span></span>
                      </label>
                    ))}
                  </fieldset>
                ))}
                <button data-confirm={`The ticked events leave their current client at once: that client's admins and team will no longer see them. They will belong to ${c.name}.`} data-confirm-label="Move events" data-confirm-title={`Move the ticked events into ${c.name}?`}>Move ticked events here</button>
              </form>
            )}
          </details>
        )}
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
