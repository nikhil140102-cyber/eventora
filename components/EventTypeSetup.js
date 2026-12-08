'use client';

import { Fragment, useState } from 'react';
import { FeatureIcon } from '@/components/icons.js';

// The "Type of event" part of the New event form.
// Choosing a type ticks the modules we recommend for it (shown with a "Recommended" tag). The person setting the event up
// can switch any module on or off before creating the event. Multi-day types ask for the number of days.
// `before` and `after` are form cells shown in the same four-column grid, so the New event form reads as two rows:
// before + Type of event, then after + Length / Number of days.
export default function EventTypeSetup({ kinds, features, defaultKind = 'mice', before = null, after = null }) {
  const [kind, setKind] = useState(defaultKind);
  const def = kinds.find((k) => k.key === kind) || kinds[0];
  const [on, setOn] = useState(() => new Set(def.features));
  const pick = (key) => {
    setKind(key);
    setOn(new Set((kinds.find((k) => k.key === key) || kinds[0]).features));
  };
  const flip = (key) => setOn((s) => { const n = new Set(s); if (n.has(key)) n.delete(key); else n.add(key); return n; });
  const rec = new Set(def.features);
  const card = (f) => (
    <label className={`fcard${rec.has(f.key) ? ' rec' : ''}`}>
      <input type="checkbox" name={`f_${f.key}`} checked={on.has(f.key)} onChange={() => flip(f.key)} />
      <span className="fc-ico"><FeatureIcon name={f.key} /></span>
      <span className="fc-txt"><b>{f.label}{rec.has(f.key) ? <em className="rec-tag">Recommended</em> : null}{f.soon ? <em className="soon-tag">Coming soon</em> : null}</b><small>{f.note}</small></span>
      <i className="fc-sw" aria-hidden="true" />
    </label>
  );
  return (
    <div className="type-setup">
      <input type="hidden" name="modules_sent" value="1" />
      <div className="top-grid">
        {before}
        <div>
          <label htmlFor="kind">Type of event</label>
          <select id="kind" name="kind" value={kind} onChange={(e) => pick(e.target.value)}>
            {kinds.map((k) => <option key={k.key} value={k.key}>{k.label}</option>)}
          </select>
        </div>
        {after}
        {def.days === 'many' ? (
          <div key={`days-${kind}`}>
            <label htmlFor="days">Number of days</label>
            <input id="days" name="days" type="number" min="1" max="30" defaultValue={def.defaultDays} />
          </div>
        ) : (
          <div><label>Length</label><div className="muted small" style={{ paddingTop: 9 }}>One day</div></div>
        )}
        {kind === 'other' ? (
          <div className="span-all">
            <label htmlFor="kind_other">What type of event is it?</label>
            <input id="kind_other" name="kind_other" maxLength={80} required placeholder="For example, a wedding or an award night" />
          </div>
        ) : null}
      </div>
      <h3 className="type-h">Modules for this {def.label.toLowerCase()}</h3>
      <p className="muted small" style={{ margin: '0 0 6px' }}>The recommended modules are already on. Switch any of them off, or switch on more. You can change this at any time in Setup.</p>
      <div className="fgrid">{features.map((f, i) => (
        <Fragment key={f.key}>
          {i === 0 || features[i - 1].group !== f.group ? <h4 className="fgroup">{f.group}</h4> : null}
          {card(f)}
        </Fragment>
      ))}</div>
    </div>
  );
}
