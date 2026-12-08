'use client';

import { useState } from 'react';

// "How will it be held?" with the fields that go with the answer: a venue for in-person and hybrid events,
// an online link for online and hybrid events. Renders three form cells, so put it inside a .form-grid.
export default function FormatPicker({ formats, defaultFormat = 'offline', defaultVenue = '', defaultLink = '', id = 'format' }) {
  const [format, setFormat] = useState(defaultFormat);
  const showVenue = format !== 'online';
  const showLink = format !== 'offline';
  return (
    <>
      <div>
        <label htmlFor={id}>How will it be held?</label>
        <select id={id} name="format" value={format} onChange={(e) => setFormat(e.target.value)}>
          {formats.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
        </select>
      </div>
      {showVenue ? (
        <div><label htmlFor={`${id}_venue`}>Venue</label><input id={`${id}_venue`} name="venue" defaultValue={defaultVenue} /></div>
      ) : <input type="hidden" name="venue" value={defaultVenue} />}
      {showLink ? (
        <div>
          <label htmlFor={`${id}_link`}>Online link (optional)</label>
          <input id={`${id}_link`} name="online_url" type="url" defaultValue={defaultLink} placeholder="https://meet.google.com/..." />
          <div className="muted small" style={{ marginTop: 4 }}>Only people registered for the event can see this link.</div>
        </div>
      ) : <input type="hidden" name="online_url" value={defaultLink} />}
    </>
  );
}
