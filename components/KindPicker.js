'use client';

import { useState } from 'react';

// "Type of event" select. Choosing "Other" shows a box to describe the type of event.
export default function KindPicker({ kinds, defaultKind = 'mice', defaultOther = '', id = 'kind', row = false }) {
  const [kind, setKind] = useState(defaultKind);
  return (
    <div className={row ? 'kind-row' : undefined}>
      <div>
        <label htmlFor={id}>Type of event</label>
        <select id={id} name="kind" value={kind} onChange={(e) => setKind(e.target.value)}>
          {kinds.map((k) => <option key={k.key} value={k.key}>{k.label}</option>)}
        </select>
      </div>
      {kind === 'other' ? (
        <div style={row ? undefined : { marginTop: 10 }}>
          <label htmlFor={`${id}_other`}>What type of event is it?</label>
          <input id={`${id}_other`} name="kind_other" defaultValue={defaultOther} maxLength={80} required placeholder="For example, a wedding, product launch or award night" />
        </div>
      ) : null}
    </div>
  );
}
