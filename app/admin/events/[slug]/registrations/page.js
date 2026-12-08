import Link from 'next/link';
import Act from '@/components/Act.js';
import RowEdit from '@/components/RowEdit.js';
import EventFrame, { Hid, loadAdminEvent } from '@/components/EventFrame.js';
import { Badge } from '@/components/ui.js';
import ImportBox from '@/components/ImportBox.js';
import * as A from '@/app/actions/admin.js';
import { approveAllPending } from '@/app/actions/approvals.js';
import { can } from '@/lib/permissions.js';
import { db } from '@/lib/db.js';
import { fmt } from '@/lib/format.js';
import ExtraInput from '@/components/ExtraInput.js';
import { extraQuestions } from '@/lib/formextra.js';
import PasswordInput from '@/components/PasswordInput.js';
import { loginInfo } from '@/lib/guestaccess.js';

export const dynamic = 'force-dynamic';
// A registration is pending, waitlisted or confirmed. Confirming it also adds the person to the Guests tab. (Older rows that were cancelled,
// rejected or marked attended keep that status and still show it, but it is no longer offered.)
const STATUSES = ['pending', 'waitlisted', 'confirmed'];
const ALL_STATUSES = ['pending', 'confirmed', 'waitlisted', 'cancelled', 'attended', 'rejected'];
const PAGE = 50;

export default async function RegistrationsTab({ params, searchParams }) {
  const { slug } = await params;
  const sp = await searchParams;
  const { event: e, user } = await loadAdminEvent(slug, 'registration.view');
  const [manage, exportCsv, canLogin, , approve] = await Promise.all(
    ['registration.manage', 'registration.export', 'registration.resend_login', 'registration.checkin', 'registration.approve'].map((p) => can(user.id, p, e.id))
  );
  const extra = await extraQuestions(e.id);
  const extraKeys = new Set(extra.map((f) => f.field_key));
  const sums = await db.one(
    `select count(*)::int as total,
            count(*) filter (where r.status = 'confirmed')::int as confirmed,
            count(*) filter (where r.status = 'pending')::int as pending,
            count(*) filter (where r.status = 'waitlisted')::int as waitlisted,
            count(*) filter (where r.status = 'attended')::int as attended,
            count(distinct lower(nullif(trim(u.company), '')))::int as companies
       from registrations r join users u on u.id = r.user_id where r.event_id = $1`,
    [e.id]
  );
  const pendingCount = sums.pending;
  const q = String(sp.q || '').trim();
  const status = ALL_STATUSES.includes(sp.status) ? sp.status : '';
  const page = Math.max(1, Number(sp.page) || 1);
  const where = `r.event_id = $1 and ($2 = '' or r.status = $2) and ($3 = '' or u.full_name ilike $4 or u.email ilike $4 or u.company ilike $4)`;
  const args = [e.id, status, q, `%${q}%`];
  const total = (await db.one(`select count(*)::int as n from registrations r join users u on u.id = r.user_id where ${where}`, args)).n;
  const regs = await db.rows(
    `select r.id, r.status, r.group_id, r.created_at, u.id as user_id, u.full_name, u.email, u.company, u.phone, u.job_title, u.last_login_at, r.answers, u.board_password_enc, u.must_change_password,
            exists (select 1 from memberships m join roles ro on ro.id = m.role_id where m.user_id = u.id and ro.key <> 'attendee') as is_team
       from registrations r join users u on u.id = r.user_id where ${where} order by r.created_at desc limit ${PAGE} offset ${(page - 1) * PAGE}`,
    args
  );
  const here = `/admin/events/${e.slug}/registrations`;
  const qs = (p) => `${here}?${new URLSearchParams({ ...(q ? { q } : {}), ...(status ? { status } : {}), ...p })}`;

  return (
    <EventFrame event={e} tab="registrations" sp={sp}>
      <div className="statrow">
        {[['Registered', sums.total], ['Confirmed', sums.confirmed], ['Pending review', sums.pending], ['Waitlisted', sums.waitlisted], ['Attended', sums.attended], ['Companies', sums.companies]].map(([l, n]) => <div key={l} className="mini"><b>{n}</b><span>{l}</span></div>)}
      </div>
      {approve && pendingCount > 0 ? (
        <div className="card flat row between">
          <div><b>{pendingCount} {pendingCount === 1 ? 'registration is' : 'registrations are'} waiting for approval.</b><div className="muted small">Accepting sends the access email with a calendar invite. Rejecting tells them politely.</div></div>
          <form action={approveAllPending}><Hid eventId={e.id} tab="registrations" /><button style={{ marginTop: 0 }}>Accept all {pendingCount}</button></form>
        </div>
      ) : null}
      <div className="card tight">
        <form className="toolbar" method="get">
          <input className="search" name="q" defaultValue={q} placeholder="Search name, email or company" />
          <select name="status" defaultValue={status} style={{ width: 'auto' }}><option value="">All statuses</option>{STATUSES.map((s) => <option key={s}>{s}</option>)}</select>
          <button className="secondary small">Filter</button>
          <span style={{ marginLeft: 'auto' }} className="muted small">{total} {total === 1 ? 'person' : 'people'}</span>
          {exportCsv ? <Link className="btn secondary small" href={`${here.replace('/registrations', '')}/export`}>Download CSV</Link> : null}
        </form>
        <div className="scroll-x"><table className={`tbl-pad fit sticky-first wide-tbl reg-tbl${extra.length ? ' has-extra' : ''}`}>
          <thead><tr><th>Name</th><th>Email</th><th>Company</th><th>Phone</th>{extra.map((f) => <th key={f.field_key}>{f.label}</th>)}{canLogin ? <th>Password</th> : null}<th>Status</th><th className="sticky-act">Actions</th></tr></thead>
          <tbody>
            {regs.map((r) => {
              const fid = `r-${r.id}`;
              return (
                <tr key={r.id}>
                  <td style={{ minWidth: 130 }}>
                    <input form={fid} name="full_name" defaultValue={r.full_name} style={{ fontWeight: 600 }} disabled={!manage} />
                  </td>
                  <td className="small email-cell" title={r.email}>{r.email}<div className="muted xs">Last login: {r.last_login_at ? fmt(r.last_login_at) : 'never'}</div>
                    {Object.keys(r.answers || {}).filter((k) => !extraKeys.has(k)).length ? (
                      <details className="reg-ans">
                        <summary>Form answers ({Object.keys(r.answers).filter((k) => !extraKeys.has(k)).length})</summary>
                        <dl>{Object.entries(r.answers).filter(([k]) => !extraKeys.has(k)).map(([k, a]) => <div key={k}><dt>{a.label}</dt><dd>{a.value}</dd></div>)}</dl>
                      </details>
                    ) : null}
                  </td>
                  <td><input form={fid} name="company" defaultValue={r.company || ''} disabled={!manage} /></td>
                  <td><input form={fid} name="phone" defaultValue={r.phone || ''} disabled={!manage} /><input form={fid} type="hidden" name="job_title" value={r.job_title || ''} /></td>
                  {extra.map((f) => <td key={f.field_key}><ExtraInput f={f} form={fid} value={r.answers?.[f.field_key]?.value || ''} disabled={!manage} /></td>)}
                  {canLogin ? (() => {
                    const li = loginInfo(r, r.status);
                    return (
                      <td className="pw-cell">
                        {li.pw ? <code title="The password this guest logs in with">{li.pw}</code> : <span className="muted small">{r.is_team ? 'Team account' : li.note}</span>}
                        {manage && !r.is_team ? (
                          <div className="pw-fields">
                            <input form={fid} name="new_password" data-label="Set a password (at least 8 characters)" placeholder="Leave empty to keep it" autoComplete="off" spellCheck={false} />
                            <input form={fid} type="checkbox" name="random_password" aria-label="Make a random password instead" />
                            <input form={fid} type="checkbox" name="email_login" aria-label="Email them the login" />
                          </div>
                        ) : null}
                      </td>
                    );
                  })() : null}
                  <td>{manage ? <select form={fid} name="status" defaultValue={r.status}>{(STATUSES.includes(r.status) ? STATUSES : [...STATUSES, r.status]).map((s) => <option key={s}>{s}</option>)}</select> : <Badge>{r.status}</Badge>}</td>
                                    <td className="sticky-act">
                    <div className="stack">
                      {manage ? <form id={fid} action={A.updateRegistration}><Hid eventId={e.id} tab="registrations" id={r.id} /><RowEdit /></form> : null}
                      {manage ? <form action={A.removeRegistration}><Hid eventId={e.id} tab="registrations" id={r.id} /><Act k="remove" /></form> : null}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table></div>
        {regs.length === 0 ? <div className="empty">No registrations match.</div> : null}
        {total > PAGE ? (
          <div className="toolbar" style={{ borderTop: '1px solid var(--line)', borderBottom: 0 }}>
            {page > 1 ? <Link className="btn secondary small" href={qs({ page: page - 1 })}>← Previous</Link> : null}
            <span className="muted small">Page {page} of {Math.ceil(total / PAGE)}</span>
            {page * PAGE < total ? <Link className="btn secondary small" href={qs({ page: page + 1 })}>Next →</Link> : null}
          </div>
        ) : null}
      </div>

      {manage ? <ImportBox event={e} kind="registrations" withEmailOption /> : null}

      {manage ? (
        <form action={A.addRegistration} className="card">
          <h2>Add a registration</h2>
          <p className="muted small">For people who register by phone or at the desk. Questions you added to the registration form appear here too. The password is optional: type one, or press Random. Left empty, they get an emailed temporary login and choose their own on first sign-in. Guests are never asked for a password on the public form.</p>
          <Hid eventId={e.id} tab="registrations" />
          <div className="form-grid">
            <div><label htmlFor="a_name">Full name</label><input id="a_name" name="full_name" required /></div>
            <div><label htmlFor="a_email">Email</label><input id="a_email" name="email" type="email" required /></div>
            <div><label htmlFor="a_phone">Phone</label><input id="a_phone" name="phone" /></div>
            <div><label htmlFor="a_company">Company</label><input id="a_company" name="company" /></div>
            <div><label htmlFor="a_job">Job title</label><input id="a_job" name="job_title" /></div>
            {extra.map((f) => <div key={f.field_key}><label htmlFor={`a_x_${f.field_key}`}>{f.label}</label><ExtraInput f={f} id={`a_x_${f.field_key}`} /></div>)}
            {canLogin ? (
              <div className="span-2"><label htmlFor="a_pw">Password</label><PasswordInput id="a_pw" />
                <label className="tog" style={{ marginTop: 8 }}><input type="checkbox" name="email_login" /><i /> Email them the login (only when the password is typed and the status is confirmed)</label></div>
            ) : null}
            <div><label htmlFor="a_status">Status</label><select id="a_status" name="status" defaultValue="confirmed">{STATUSES.map((s) => <option key={s}>{s}</option>)}</select></div>
          </div>
          <button>Add registration</button>
        </form>
      ) : null}
    </EventFrame>
  );
}
