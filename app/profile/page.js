import Link from 'next/link';
import Dash from '@/components/Dash.js';
import { Alert, PageHead } from '@/components/ui.js';
import { saveProfile } from '@/app/actions/profile.js';
import { requireUser } from '@/lib/auth.js';
import { db } from '@/lib/db.js';
import { fmt } from '@/lib/format.js';
import { describe } from '@/lib/auditlog.js';

export const dynamic = 'force-dynamic';

// Everyone's own page: who they are in Eventora, their roles, their details, their password and what they did lately.
export default async function ProfilePage({ searchParams }) {
  const sp = await searchParams;
  const me = await requireUser();
  const u = await db.one('select id, email, full_name, phone, company, job_title, status, created_at, last_login_at from users where id = $1', [me.id]);
  const roles = await db.rows(
    `select r.key, r.name, e.title as event, e.slug from memberships m join roles r on r.id = m.role_id left join events e on e.id = m.event_id
      where m.user_id = $1 order by array_position(array['super_admin','admin','event_manager','reception','hotel_reception','photographer','intern','vendor','client','attendee'], r.key), e.title`,
    [me.id]
  );
  const recent = await db.rows(
    `select a.action, a.entity, a.detail, a.created_at, te.title as target_event, coalesce(nullif(tu.full_name, ''), tu.email) as target_user, de.title as detail_event
       from audit_log a
       left join events te on a.entity = 'event' and te.id::text = a.entity_id
       left join users tu on a.entity = 'user' and tu.id::text = a.entity_id
       left join events de on de.id::text = a.detail->>'event_id'
      where a.actor_id = $1 order by a.created_at desc, a.id desc limit 8`,
    [me.id]
  );
  const initials = (u.full_name || u.email).split(/\s+/).filter(Boolean).map((w) => w[0]).slice(0, 2).join('').toUpperCase();

  return (
    <Dash active="profile">
      <PageHead title="My profile" sub="Your details, your roles and your password." />
      <Alert error={sp.error} notice={sp.notice} />

      <div className="profile-grid">
        <div className="card profile-who">
          <div className="profile-av">{initials}</div>
          <h2>{u.full_name || u.email}</h2>
          <p className="muted" style={{ margin: '0 0 .9rem' }}>{u.email}</p>
          <div className="profile-roles">
            {roles.length === 0 ? <span className="muted small">No roles yet.</span> : roles.map((r, i) => (
              <span key={i} className="profile-role"><b>{r.name}</b>{r.event ? <i>{r.event}</i> : null}</span>
            ))}
          </div>
          <dl className="profile-facts">
            <div><dt>Account</dt><dd>{u.status === 'active' ? 'Active' : u.status}</dd></div>
            <div><dt>Member since</dt><dd>{fmt(u.created_at)}</dd></div>
            <div><dt>Last sign-in</dt><dd>{u.last_login_at ? fmt(u.last_login_at) : 'This is your first visit'}</dd></div>
          </dl>
        </div>

        <div className="profile-main">
          <form action={saveProfile} className="card">
            <h2>Your details</h2>
            <div className="form-grid">
              <div><label htmlFor="pf-name">Full name</label><input id="pf-name" name="full_name" defaultValue={u.full_name} required maxLength={120} autoComplete="name" /></div>
              <div><label htmlFor="pf-email">Email</label><input id="pf-email" value={u.email} readOnly disabled /><span className="muted small">This is what you sign in with. Ask an admin if it has to change.</span></div>
              <div><label htmlFor="pf-phone">Phone</label><input id="pf-phone" name="phone" defaultValue={u.phone} maxLength={40} autoComplete="tel" /></div>
              <div><label htmlFor="pf-co">Company</label><input id="pf-co" name="company" defaultValue={u.company} maxLength={120} autoComplete="organization" /></div>
              <div><label htmlFor="pf-job">Job title</label><input id="pf-job" name="job_title" defaultValue={u.job_title} maxLength={120} autoComplete="organization-title" /></div>
            </div>
            <button>Save my details</button>
          </form>

          <div className="card">
            <h2>Password</h2>
            <p className="muted" style={{ marginTop: 0 }}>Choose a new password whenever you like. You will need your current one.</p>
            <Link className="btn secondary" href="/change-password" style={{ marginTop: 0 }}>Change password</Link>
          </div>

          <div className="card tight">
            <div className="toolbar"><b>What you did lately</b><span className="muted small">The last few changes made with your account.</span></div>
            {recent.length === 0 ? <p className="muted" style={{ margin: 0, padding: '0 1.2rem 1.1rem' }}>Nothing yet.</p> : (
              <table className="tbl-pad"><tbody>
                {recent.map((r, i) => <tr key={i}><td className="small nowrap muted">{fmt(r.created_at)}</td><td>{describe({ ...r, target_person: '' })}</td></tr>)}
              </tbody></table>
            )}
          </div>
        </div>
      </div>
    </Dash>
  );
}
