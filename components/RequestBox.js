// The Requests box: a form to ask the team for something, and the person's own requests with their answers.
// Used on the guest portal (Requests tab) and on the client board. Server component: the forms call server actions.
import { cancelRequest, sendRequest } from '@/app/actions/requests.js';
import { REQUEST_KINDS, kindLabel, statusLabel } from '@/lib/requests.js';

const sent = (d, tz) => new Date(d).toLocaleDateString('en-IN', { timeZone: tz || 'Asia/Kolkata', day: 'numeric', month: 'short' });
const needed = (ymd) => new Date(`${ymd}T00:00:00Z`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });

export default function RequestBox({ eventId, source, list = [], tz, intro }) {
  return (
    <div className="rq" id="request">
      <form action={sendRequest} className="rq-form" data-request-form>
        <input type="hidden" name="event_id" value={eventId} />
        <input type="hidden" name="source" value={source} />
        <h2>New request</h2>
        {intro ? <p className="rq-intro">{intro}</p> : null}
        <div className="rq-row">
          <label><span>What do you need</span>
            <select name="kind" defaultValue="cab">
              {REQUEST_KINDS.map((k) => <option key={k.key} value={k.key}>{k.label}</option>)}
            </select>
          </label>
          <label><span>By when <span className="rq-opt">(optional)</span></span>
            <input type="date" name="needed_on" />
          </label>
        </div>
        <label><span>Tell us more</span>
          <textarea name="details" rows={3} maxLength={1000} required placeholder="For example: I need a cab from the airport on Friday at 6 pm, two people with luggage" />
        </label>
        <div className="rq-actions"><button>Send request</button></div>
      </form>
      <div className="rq-list">
        <h2>Your requests</h2>
        {list.length === 0 ? <p className="rq-empty">You have not sent any request yet.</p> : null}
        {list.map((r) => (
          <div key={r.id} className={`rq-item ${r.status}`} data-request={r.status}>
            <div className="rq-top"><b>{kindLabel(r.kind)}</b><span className={`rq-st ${r.status}`}>{statusLabel(r.status)}</span></div>
            <p className="rq-d">{r.details}</p>
            <div className="rq-meta">Sent {sent(r.created_at, tz)}{r.needed_on ? ` · needed by ${needed(r.needed_on)}` : ''}</div>
            {r.reply ? <div className="rq-reply"><b>Reply from the team:</b> {r.reply}</div> : null}
            {r.status === 'pending' ? (
              <form action={cancelRequest} className="rq-cancel">
                <input type="hidden" name="id" value={r.id} />
                <button className="secondary small">Cancel request</button>
              </form>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  );
}
