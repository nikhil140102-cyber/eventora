import EventFrame, { loadAdminEvent } from '@/components/EventFrame.js';
import PrintButton from '@/components/PrintButton.js';
import { db } from '@/lib/db.js';
import { appUrl } from '@/lib/mail.js';
import { fmt } from '@/lib/format.js';
import { loginInfo } from '@/lib/guestaccess.js';
import { reissueGuestLogin, setGuestPassword } from '@/app/actions/approvals.js';

export const dynamic = 'force-dynamic';

// Printable guest boards. Every confirmed guest gets one: GUEST, their name, their login ID and password, and the date their
// login works until (15 days after the event). A guest who has chosen their own password sees "chosen by the guest" instead.
export default async function BoardsTab({ params, searchParams }) {
  const { slug } = await params;
  const sp = await searchParams;
  const { event: e } = await loadAdminEvent(slug, 'registration.resend_login');
  const rows = await db.rows(
    `select r.id as reg_id, r.status, u.full_name, u.email, u.company, u.access_until, u.board_password_enc, u.must_change_password
       from registrations r join users u on u.id = r.user_id
      where r.event_id = $1 and r.status in ('confirmed','attended') order by u.full_name`,
    [e.id]
  );
  const login = `${appUrl()}/login`;
  return (
    <EventFrame event={e} tab="guests" sp={sp}>
      <div className="card tight no-print">
        <div className="toolbar"><b>Guest boards</b><span className="muted small">One board per confirmed guest, with their login ID and password. The login works until 15 days after the event. Print them or hand them out at the desk.</span>
          <span className="row" style={{ gap: 8, marginLeft: 'auto' }}><a className="btn small secondary" style={{ marginTop: 0 }} href={`/admin/events/${e.slug}/guests`}>Back to guests</a><PrintButton /></span>
        </div>
      </div>
      {rows.length === 0 ? <div className="card"><div className="empty">No confirmed guests yet. Confirm a registration and its guest board appears here.</div></div> : (
        <div className="board-grid">
          {rows.map((g) => {
            const { pw, note } = loginInfo(g, g.status);
            return (
              <div key={g.reg_id} className="board">
                <div className="b-tag">GUEST</div>
                <div className="b-name">{g.full_name || g.email}</div>
                {g.company ? <div className="b-co">{g.company}</div> : null}
                <div className="b-ev">{e.title}</div>
                <dl className="b-cred">
                  <dt>Login ID</dt><dd>{g.email}</dd>
                  <dt>Password</dt><dd>{pw ? <code>{pw}</code> : <span className="muted">{note === 'Temporary login emailed' ? 'Temporary login emailed. Press Random password to print one.' : note}</span>}</dd>
                  <dt>Valid until</dt><dd>{g.access_until ? fmt(g.access_until).split(',')[0] : <span className="muted">No end date yet</span>}</dd>
                </dl>
                <div className="b-url">{login}</div>
                <form action={reissueGuestLogin} className="no-print" style={{ marginTop: 8 }}>
                  <input type="hidden" name="event_id" value={e.id} /><input type="hidden" name="id" value={g.reg_id} />
                  <button className="small secondary" style={{ marginTop: 0 }} data-confirm="This replaces their current password with a new one and extends the login to 15 days after the event.">Random password</button>
                </form>
                <form action={setGuestPassword} className="no-print board-pw">
                  <input type="hidden" name="event_id" value={e.id} /><input type="hidden" name="id" value={g.reg_id} />
                  <input name="password" minLength={8} autoComplete="off" spellCheck={false} placeholder="Or type a password" aria-label={`Type a password for ${g.full_name || g.email}`} />
                  <button className="small secondary" data-confirm="This replaces their current password with the one you typed and extends the login to 15 days after the event.">Set</button>
                </form>
              </div>
            );
          })}
        </div>
      )}
    </EventFrame>
  );
}
