import Link from 'next/link';
import Dash from '@/components/Dash.js';
import { Alert, Badge, PageHead, Stat } from '@/components/ui.js';
import { inviteUser } from '@/app/actions/admin.js';
import { purgeDocumentsNow } from '@/app/actions/documents.js';
import { savePlatformSettings, createTestLogins } from '@/app/actions/platform.js';
import { guard } from '@/lib/guard.js';
import { db, getDb } from '@/lib/db.js';
import { fmt } from '@/lib/format.js';
import { getSettings } from '@/lib/settings.js';
import { purgeExpiredDocuments } from '@/lib/docstore.js';
import { migrations } from '@/lib/migrations.js';

export const dynamic = 'force-dynamic';

// The Super Admin's page: platform-wide settings, the top accounts, data retention and system health.
export default async function PlatformPage({ searchParams }) {
  const sp = await searchParams;
  await guard('platform.manage');
  await purgeExpiredDocuments();
  const events = await db.rows('select id, title from events order by starts_at nulls last');
  const [settings, org, top, counts, mail, audits, conn] = await Promise.all([
    getSettings(),
    db.one('select id, name from organizations order by created_at limit 1'),
    db.rows(
      `select u.id, u.full_name, u.email, u.status, u.last_login_at, r.key, r.name as role
         from memberships m join roles r on r.id = m.role_id join users u on u.id = m.user_id
        where r.key in ('super_admin','owner') order by (r.key = 'super_admin') desc, u.full_name`
    ),
    db.one(
      `select (select count(*)::int from users) as users,
              (select count(*)::int from users where status = 'active') as active,
              (select count(*)::int from events) as events,
              (select count(*)::int from registrations) as registrations,
              (select count(*)::int from guest_documents) as documents,
              (select count(*)::int from guest_documents where delete_after < now() + interval '7 days') as docs_soon`
    ),
    db.one(
      `select count(*) filter (where created_at > now() - interval '7 days')::int as week,
              count(*) filter (where status = 'failed' and created_at > now() - interval '7 days')::int as failed from email_log`
    ),
    db.rows(
      `select a.action, a.created_at, u.email from audit_log a left join users u on u.id = a.actor_id
        where a.action like 'platform.%' or a.action like 'membership.%' or a.action like 'user.password%' or a.action like 'role%' or a.action like 'document.%'
        order by a.created_at desc limit 12`
    ),
    getDb(),
  ]);

  return (
    <Dash active="platform">
      <PageHead title="Platform" sub="Settings and safeguards for the whole app. Only a Super Admin sees this page." />
      <Alert error={sp.error} notice={sp.notice} />

      <div className="grid stats">
        <Stat value={counts.users} label="People" note={`${counts.active} active`} />
        <Stat value={counts.events} label="Events" />
        <Stat value={counts.registrations} label="Registrations" />
        <Stat value={counts.documents} label="ID documents stored" note={counts.docs_soon ? `${counts.docs_soon} due for deletion within a week` : null} />
        <Stat value={mail.week} label="Emails, last 7 days" note={mail.failed ? `${mail.failed} failed` : null} tone={mail.failed ? 'amber' : undefined} />
      </div>

      <div className="grid wide-narrow">
        <form action={savePlatformSettings} className="card">
          <h2>Settings</h2>
          <label htmlFor="org_name">Organisation name</label><input id="org_name" name="org_name" defaultValue={org.name} required />
          <label htmlFor="ret">Keep ID documents for (days after the event ends)</label>
          <input id="ret" name="document_retention_days" type="number" min="1" max="365" defaultValue={settings.document_retention_days} required />
          <p className="muted small">Applies to documents uploaded from now on. Expired documents are deleted automatically.</p>
          <div style={{ margin: '12px 0' }}>
            <label className="tog"><input type="checkbox" name="public_registration_enabled" defaultChecked={settings.public_registration_enabled === '1'} /><i /> Public registration is on (turn off to pause every event&apos;s sign-up form)</label>
          </div>
          <div style={{ margin: '12px 0' }}>
            <label className="tog"><input type="checkbox" name="sync_api_enabled" defaultChecked={settings.sync_api_enabled === '1'} /><i /> Landing-page sync is on (the key-protected endpoint that creates registrations)</label>
          </div>
          <div style={{ margin: '12px 0' }}>
            <label className="tog"><input type="checkbox" name="audit_show_super" defaultChecked={settings.audit_show_super === '1'} /><i /> Show Super Admin changes to Admins in the Audit log (off: an Admin sees only what their own team changed)</label>
          </div>
          <button>Save settings</button>
        </form>

        <div className="card flat">
          <h2>System</h2>
          <table><tbody>
            <tr><td className="muted">Database</td><td>{conn.kind === 'pg' ? 'Postgres (DATABASE_URL)' : 'Embedded local database'}</td></tr>
            <tr><td className="muted">Migrations</td><td>{migrations.length} applied</td></tr>
            <tr><td className="muted">Real email</td><td>{process.env.SMTP_URL ? 'SMTP is configured' : 'Not configured (emails are only logged)'}</td></tr>
            <tr><td className="muted">Session secret</td><td>{process.env.AUTH_SECRET ? 'Set' : process.env.NODE_ENV === 'production' ? 'Missing' : 'Development default'}</td></tr>
            <tr><td className="muted">Document key</td><td>{process.env.DOCUMENTS_KEY ? 'Own key (DOCUMENTS_KEY)' : 'Derived from AUTH_SECRET'}</td></tr>
            <tr><td className="muted">Web address</td><td>{process.env.APP_URL || 'http://localhost:3000 (default)'}</td></tr>
          </tbody></table>
          <form action={purgeDocumentsNow} style={{ marginTop: 12 }}><button className="secondary small" style={{ marginTop: 0 }} data-confirm="Every ID document past the retention period is deleted for good." data-confirm-label="Delete them" data-confirm-title="Delete expired documents now?">Delete expired documents now</button></form>
        </div>
      </div>

      <form action={createTestLogins} className="card">
        <h2>Test logins</h2>
        <p className="muted small">Make four logins to see the app the way other people do: an <b>Event manager</b>, a <b>Client</b> (view only) a <b>Cab / hotel vendor</b> and a <b>Registration desk</b>. The client, vendor and reception see only the event you choose. Open a private window to try each one. Running this again resets their password. When you are done, deactivate them on the Users screen.</p>
        <div className="form-grid">
          <div><label htmlFor="tl_event">Event</label><select id="tl_event" name="event_id" required defaultValue="">
            <option value="" disabled>Choose an event</option>
            {events.map((e) => <option key={e.id} value={e.id}>{e.title}</option>)}
          </select></div>
          <div><label htmlFor="tl_pw">Password for all four (10+ characters)</label><input id="tl_pw" name="test_password" type="password" minLength={10} required autoComplete="new-password" /></div>
        </div>
        <button>Create the test logins</button>
      </form>

      <div className="card tight">
        <div className="toolbar"><b>Super Admins and Owners</b><span className="muted small">Only a Super Admin can add or change a Super Admin. Owners can change Owners. There must always be at least one Super Admin.</span></div>
        <table className="tbl-pad">
          <thead><tr><th>Person</th><th>Role</th><th>Status</th><th>Last login</th><th /></tr></thead>
          <tbody>{top.map((t, i) => (
            <tr key={`${t.id}-${i}`}>
              <td><b>{t.full_name || t.email}</b><div className="muted small">{t.email}</div></td>
              <td><Badge tone={t.key === 'super_admin' ? 'indigo' : 'grey'}>{t.role}</Badge></td>
              <td><Badge>{t.status}</Badge></td>
              <td className="muted small nowrap">{t.last_login_at ? fmt(t.last_login_at) : 'Never'}</td>
              <td><Link className="btn small secondary" href={`/admin/users/${t.id}`}>Open</Link></td>
            </tr>
          ))}</tbody>
        </table>
        <details style={{ padding: '0 20px 16px' }}>
          <summary style={{ cursor: 'pointer', fontWeight: 700 }}>+ Add a Super Admin or Owner</summary>
          <form action={inviteUser} style={{ marginTop: 10 }}>
            <input type="hidden" name="return_to" value="/admin/platform" />
            <div className="form-grid">
              <div><label htmlFor="p_name">Full name</label><input id="p_name" name="full_name" required /></div>
              <div><label htmlFor="p_email">Email</label><input id="p_email" name="email" type="email" required /></div>
              <div><label htmlFor="p_role">Role</label><select id="p_role" name="role" defaultValue="owner"><option value="owner">Owner</option><option value="super_admin">Super Admin</option></select></div>
              <div><label htmlFor="p_pw">Password (optional)</label><input id="p_pw" name="password" type="text" minLength={8} autoComplete="off" placeholder="Leave empty to email a temporary one" /></div>
            </div>
            <button>Add</button>
          </form>
        </details>
      </div>

      <div className="card">
        <h2>Recent sensitive activity</h2>
        {audits.length === 0 ? <p className="muted">Nothing yet.</p> : audits.map((a, i) => (
          <div key={i} className="act-row"><div style={{ flex: 1 }}><b>{a.action.replace(/[._]/g, ' ')}</b><div className="muted small">{a.email || 'System'}</div></div><span className="muted small">{fmt(a.created_at)}</span></div>
        ))}
        <p className="muted small" style={{ marginTop: 10 }}>The full list is in the <Link href="/admin/audit">audit log</Link>.</p>
      </div>
    </Dash>
  );
}
