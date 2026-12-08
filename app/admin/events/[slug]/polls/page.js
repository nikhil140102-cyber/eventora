import EventFrame, { Hid, loadAdminEvent } from '@/components/EventFrame.js';
import Act from '@/components/Act.js';
import RowEdit from '@/components/RowEdit.js';
import LiveResults from '@/components/LiveResults.js';
import { Badge } from '@/components/ui.js';
import * as A from '@/app/actions/admin.js';
import { setPollStatus } from '@/app/actions/polls.js';
import { can } from '@/lib/permissions.js';
import { db } from '@/lib/db.js';

export const dynamic = 'force-dynamic';

export default async function PollsTab({ params, searchParams }) {
  const { slug } = await params;
  const sp = await searchParams;
  const { event: e, user } = await loadAdminEvent(slug);
  const [manage, control] = await Promise.all([can(user.id, 'poll.manage', e.id), can(user.id, 'poll.control', e.id)]);
  if (!manage && !control) return <EventFrame event={e} tab="polls" sp={sp}><p className="card muted">You do not have access to polls for this event.</p></EventFrame>;
  const polls = await db.rows('select * from polls where event_id = $1 order by created_at', [e.id]);
  for (const p of polls) p.options = await db.rows('select option_id as id, label, votes from v_poll_results where poll_id = $1 order by position', [p.id]);
  const here = `/admin/events/${e.slug}/polls`;

  return (
    <EventFrame event={e} tab="polls" sp={sp}>
      {polls.length === 0 ? <p className="card muted">No polls yet. Create one below.</p> : null}
      <div className="grid even">
        {polls.map((p) => (
          <div key={p.id} className="card">
            <div className="row between" style={{ marginBottom: 8 }}>
              <Badge tone={p.status === 'open' ? 'live' : undefined}>{p.status}</Badge>
              <span className="muted small">{p.options.reduce((n, o) => n + o.votes, 0)} votes</span>
            </div>
            {manage ? (
              <form action={A.updatePoll} className="row" style={{ flexWrap: 'nowrap' }}>
                <Hid eventId={e.id} tab="polls" extra={{ poll_id: p.id }} />
                <input name="question" defaultValue={p.question} style={{ fontWeight: 600 }} />
                <button className="small" style={{ marginTop: 0 }}>Save</button>
              </form>
            ) : <h3>{p.question}</h3>}

            <div style={{ margin: '12px 0' }}>
              <LiveResults pollId={p.id} initial={{ status: p.status, options: p.options }} />
            </div>

            {manage ? (
              <details>
                <summary className="small" style={{ cursor: 'pointer', color: 'var(--accent)', fontWeight: 600 }}>Edit options</summary>
                <table style={{ marginTop: 8 }}>
                  <tbody>
                    {p.options.map((o) => {
                      const fid = `o-${o.id}`;
                      return (
                        <tr key={o.id}>
                          <td><input form={fid} name="label" defaultValue={o.label} /></td>
                          <td className="muted small">{o.votes}</td>
                          <td className="sticky-act"><div className="stack">
                            <form id={fid} action={A.updateOption}><Hid eventId={e.id} tab="polls" id={o.id} extra={{ poll_id: p.id }} /><RowEdit /></form>
                            <form action={A.deleteOption}><Hid eventId={e.id} tab="polls" id={o.id} extra={{ poll_id: p.id }} /><Act k="remove" /></form>
                          </div></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                <form action={A.addOption} className="row" style={{ flexWrap: 'nowrap', marginTop: 8 }}>
                  <Hid eventId={e.id} tab="polls" extra={{ poll_id: p.id }} />
                  <input name="label" placeholder="New option" required />
                  <button className="small secondary" style={{ marginTop: 0 }}>Add</button>
                </form>
              </details>
            ) : null}

            <div className="row" style={{ marginTop: 12 }}>
              {control ? ['draft', 'open', 'closed'].filter((s) => s !== p.status).map((s) => (
                <form key={s} action={setPollStatus}>
                  <input type="hidden" name="poll_id" value={p.id} /><input type="hidden" name="status" value={s} /><input type="hidden" name="return_to" value={here} />
                  <button className="small secondary">{s === 'open' ? (p.status === 'closed' ? 'Reopen' : 'Open') : s === 'closed' ? 'Close' : 'Back to draft'}</button>
                </form>
              )) : null}
              {manage ? <form action={A.deletePoll}><Hid eventId={e.id} tab="polls" id={p.id} /><button className="small danger" data-confirm="The poll, its options and all votes are deleted.">Delete poll</button></form> : null}
            </div>
          </div>
        ))}
      </div>
      {manage ? (
        <form action={A.createPoll} className="card">
          <h2>New poll</h2>
          <Hid eventId={e.id} tab="polls" />
          <label htmlFor="p_q">Question</label><input id="p_q" name="question" required />
          <label htmlFor="p_o">Options (one per line, at least two)</label><textarea id="p_o" name="options" required />
          <button>Create poll</button>
        </form>
      ) : null}
    </EventFrame>
  );
}
