import CountUp from '@/components/CountUp.js';

export function Alert({ error, notice }) {
  return (
    <>
      {error ? <p className="alert error">{error}</p> : null}
      {notice ? <p className="alert ok">{notice}</p> : null}
    </>
  );
}

const TONES = {
  confirmed: 'green',
  attended: 'green',
  open: 'green',
  active: 'green',
  sent: 'green',
  pending: 'amber',
  hidden: 'grey',
  waitlisted: 'amber',
  draft: 'amber',
  invited: 'amber',
  logged: 'grey',
  queued: 'amber',
  sending: 'amber',
  scheduled: 'amber',
  done: 'green',
  closed: 'grey',
  attended: 'green',
  archived: 'grey',
  cancelled: 'red',
  rejected: 'red',
  verified: 'green',
  delayed: 'amber',
  changed: 'amber',
  booked: 'green',
  not_booked: 'amber',
  disabled: 'red',
  failed: 'red',
};

export function Badge({ children, tone }) {
  const t = tone || TONES[String(children).toLowerCase()] || 'grey';
  const label = ({ pending: 'Pending review', waitlisted: 'Pending review', not_booked: 'Not booked' })[String(children).toLowerCase()] || children;
  return <span className={`badge ${t}`}>{label}</span>;
}

// Page title row with optional actions on the right.
export function PageHead({ title, sub, crumb, children }) {
  return (
    <div className="head">
      <div>
        {crumb ? <div className="crumb">{crumb}</div> : null}
        <h1>{title}</h1>
        {sub ? <div className="muted">{sub}</div> : null}
      </div>
      {children ? <div className="row">{children}</div> : null}
    </div>
  );
}

export function Stat({ value, label, note, tone }) {
  return (
    <div className="stat">
      <span>{label}</span>
      <b><CountUp value={value} /></b>
      {note ? <em style={tone === 'amber' ? { color: 'var(--amber)' } : tone === 'red' ? { color: 'var(--red)' } : undefined}>{note}</em> : null}
    </div>
  );
}

// Bar chart drawn with CSS so it animates in. `data` is [{ label, value }].
export function BarChart({ data, highlight = 3 }) {
  const max = Math.max(1, ...data.map((d) => d.value));
  return (
    <>
      <div className="chart">
        {data.map((d, i) => (
          <div key={i} className={`col${i >= data.length - highlight ? ' hi' : ''}`}>
            <span className="tip">{d.title || `${d.label}: ${d.value}`}</span>
            <div className="b" style={{ height: `${Math.max(2, (d.value / max) * 100)}%`, animationDelay: `${i * 40}ms` }} />
          </div>
        ))}
      </div>
      <div className="axis">{data.map((d, i) => <span key={i}>{d.label}</span>)}</div>
    </>
  );
}

export function Progress({ value, max }) {
  const pct = max ? Math.min(100, Math.round((value * 100) / max)) : 0;
  return <div className="prog" title={max ? `${value} of ${max}` : ''}><i style={{ width: `${pct}%` }} /></div>;
}
