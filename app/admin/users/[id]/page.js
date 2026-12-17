import Link from 'next/link';
import { notFound } from 'next/navigation';
import Dash from '@/components/Dash.js';
import { Alert, Badge, PageHead } from '@/components/ui.js';
import * as A from '@/app/actions/admin.js';
import { assignClientPerson, removeClientMember } from '@/app/actions/clients.js';
import { guard } from '@/lib/guard.js';
import { db } from '@/lib/db.js';
import { VISIBLE_ROLES, scopeLabel } from '@/lib/catalog.js';
import { fmt, isUuid } from '@/lib/format.js';
import { clientChoices, clientFilter, userRoles } from '@/lib/permissions.js';
import { canManageUser } from '@/lib/clients.js';

export const dynamic = 'force-dynamic';

export default async function UserDetail({ params, searchParams }) {
  const { id } = await params;
  const sp = await searchParams;
  const me = await guard('user.manage');
  if (!isUuid(id)) notFound();
  const u = await db.one('select * from users where id = $1', [id]);
  if (!u) notFound();
  // An admin can only open people who belong to their own client(s); anyone else looks like a page that does not exist.
  if (!(await canManageUser(me.id, id))) notFound();
  const scope = await clientFilter(me.id);
  const clients = await clientChoices(me.id);
  const myRoles = await userRoles(me.id);
  const iAmSuper = myRoles.some((r) => r.key === 'super_admin');
  const iAmOwner = iAmSuper; // only a Super Admin hands out the Admin role
  const [memberships, roles, events, regs, workClients] = await Promise.all([
    userRoles(id),
    db.rows('select * from roles order by name'),
    db.rows('select id, title from events where deleted_at is null and ($1::uuid[] is null or client_id = any($1::uuid[])) order by starts_at nulls last', [scope]),
    db.rows(`select r.status, e.title, e.slug from registrations r join events e on e.id = r.event_id where r.user_id = $1 and ($2::uuid[] is null or e.client_id = any($2::uuid[])) order by r.created_at desc`, [id, scope]),
    db.rows(`select c.name from client_members cm join clients c on c.id = cm.client_id where cm.user_id = $1 and ($2::uuid[] is null or c.id = any($2::uuid[])) order by c.name`, [id, scope]),
  ]);

  const targetSuper = memberships.some((m) => m.key === 'super_admin');
  const everyClient = iAmSuper ? await db.rows(`select c.id, c.name, c.status, exists (select 1 from client_members cm where cm.client_id = c.id and cm.user_id = $1) as has from clients c order by c.is_default desc, lower(c.name)`, [id]) : [];
  const allClients = { mine: everyClient.filter((c) => c.has), free: everyClient.filter((c) => !c.has && c.status === 'active') };
  const locked = u.id !== me.id && !iAmSuper && targetSuper;
  const roleChoices = roles.filter((r) => VISIBLE_ROLES.includes(r.key) && (iAmOwner || r.key !== 'admin') && (iAmSuper || r.key !== 'super_admin'));
  return (
    <Dash active="users">
      <PageHead crumb={<><Link href="/admin/users">Users</Link> / {u.full_name || u.email}</>} title={<>{u.full_name || u.email} <Badge>{u.status}</Badge></>} sub={`Last login: ${u.last_login_at ? fmt(u.last_login_at) : 'never'} · Source: ${u.source.replace('_', ' ')}${workClients.length ? ` · Client: ${workClients.map((c) => c.name).join(', ')}` : ''}`} />
      <Alert error={sp.error} notice={sp.notice} />
      {locked ? <p className="alert info">This is a Super Admin account. Only a Super Admin can change it.</p> : null}

      {iAmSuper && !targetSuper ? (
        <div className="card flat">
          <h2>Clients</h2>
          {allClients.mine.length ? (
            <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
              {allClients.mine.map((c) => (
                <form key={c.id} action={removeClientMember} className="row" style={{ gap: 6 }}>
                  <input type="hidden" name="client_id" value={c.id} /><input type="hidden" name="user_id" value={u.id} /><input type="hidden" name="back" value="user" />
                  <Badge>{c.name}</Badge>
                  <button className="small danger" style={{ marginTop: 0 }} data-confirm={`${u.full_name || u.email} will no longer see anything of ${c.name}, including any role on its events.`} data-confirm-label="Remove" data-confirm-title={`Remove from ${c.name}?`}>Remove</button>
                </form>
              ))}
            </div>
          ) : <p className="muted small">Not in any client yet. Guests are seen through the events they registered for.</p>}
          {allClients.free.length ? (
            <form action={assignClientPerson}>
              <input type="hidden" name="user_id" value={u.id} /><input type="hidden" name="back" value="user" />
              <div className="form-grid">
                <div><label htmlFor="cl_add">Add to a client</label>
                  <select id="cl_add" name="client_id" required defaultValue=""><option value="" disabled>Choose a client…</option>{allClients.free.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
              </div>
              <div className="row" style={{ gap: 8, marginTop: 8 }}>
                <button name="as" value="team" style={{ marginTop: 0 }}>Add as a team member</button>
                <button name="as" value="admin" className="secondary" style={{ marginTop: 0 }}>Make an Admin of it</button>
              </div>
            </form>
          ) : null}
        </div>
      ) : null}

      <div className="grid wide-narrow">
        <form action={A.updateUser} className="card flat">
          <h2>Profile</h2>
          <input type="hidden" name="id" value={u.id} />
          <div className="form-grid">
            <div><label htmlFor="full_name">Full name</label><input id="full_name" name="full_name" defaultValue={u.full_name} required /></div>
            <div><label htmlFor="email">Email</label><input id="email" name="email" type="email" defaultValue={u.email} required /></div>
            <div><label htmlFor="phone">Phone</label><input id="phone" name="phone" defaultValue={u.phone || ''} /></div>
            <div><label htmlFor="company">Company</label><input id="company" name="company" defaultValue={u.company || ''} /></div>
            <div><label htmlFor="job_title">Job title</label><input id="job_title" name="job_title" defaultValue={u.job_title || ''} /></div>
          </div>
          <button>Save profile</button>
        </form>

        <div className="card flat">
          <h2>Account</h2>
          <p className="muted small">Set a password yourself (no email is sent, they are not forced to change it), or email them a temporary one.</p>
          <form action={A.setUserPassword} style={{ marginBottom: 12 }}>
            <input type="hidden" name="id" value={u.id} />
            <div className="form-grid">
              <div><label htmlFor="sp_pw">New password</label><input id="sp_pw" name="password" type="password" minLength={8} required autoComplete="new-password" /></div>
              <div><label htmlFor="sp_cf">Confirm</label><input id="sp_cf" name="confirm" type="password" minLength={8} required autoComplete="new-password" /></div>
            </div>
            <button className="small">Set password</button>
          </form>
          <div className="row">
            <form action={A.resendUserLogin}><input type="hidden" name="id" value={u.id} /><button className="secondary small" style={{ marginTop: 0 }}>Resend login</button></form>
            {u.id !== me.id ? (
              <form action={A.setUserStatus}><input type="hidden" name="id" value={u.id} /><input type="hidden" name="status" value={u.status === 'disabled' ? 'active' : 'disabled'} />
                <button className={`small ${u.status === 'disabled' ? '' : 'danger'}`} style={{ marginTop: 0 }}>{u.status === 'disabled' ? 'Activate account' : 'Deactivate account'}</button></form>
            ) : <span className="muted small">This is you.</span>}
          </div>
        </div>
      </div>

      <div className="grid even">
        <div className="card flat">
          <h2>Roles</h2>
          {memberships.length === 0 ? <p className="muted">No roles yet.</p> : null}
          {memberships.map((m) => (
            <div key={m.membership_id} className="act-row">
              <div style={{ flex: 1 }}><b>{m.name}</b><div className="muted small">{m.event_title ? `Event: ${m.event_title}` : 'Whole organisation'}</div></div>
              <form action={A.removeMembership}><input type="hidden" name="id" value={m.membership_id} /><button className="small danger" style={{ marginTop: 0 }}>Remove</button></form>
            </div>
          ))}
          <form action={A.addMembership} style={{ marginTop: 12, borderTop: '1px solid var(--line)', paddingTop: 8 }}>
            <input type="hidden" name="user_id" value={u.id} />
            <div className="form-grid">
              <div><label htmlFor="m_role">Add a role</label><select id="m_role" name="role">{roleChoices.map((r) => <option key={r.id} value={r.key}>{r.name} ({scopeLabel(r)})</option>)}</select></div>
              <div><label htmlFor="m_event">Event (one-event roles; empty gives Hotel reception a whole client)</label><select id="m_event" name="event_id" defaultValue=""><option value="">–</option>{events.map((e) => <option key={e.id} value={e.id}>{e.title}</option>)}</select></div>
              {clients.length > 1 ? <div><label htmlFor="m_client">Client (organisation roles)</label><select id="m_client" name="client_id" defaultValue={clients.find((c) => c.is_default)?.id || ''}>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
                : clients.length === 1 ? <input type="hidden" name="client_id" value={clients[0].id} /> : null}
            </div>
            <button className="small">Add role</button>
          </form>
        </div>
        <div className="card flat">
          <h2>Event registrations</h2>
          {regs.length === 0 ? <p className="muted">Not registered for any events.</p> : regs.map((r) => (
            <div key={r.slug} className="act-row"><div style={{ flex: 1 }}><Link href={`/admin/events/${r.slug}/registrations`}>{r.title}</Link></div><Badge>{r.status}</Badge></div>
          ))}
        </div>
      </div>
    </Dash>
  );
}
