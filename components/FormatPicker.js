'use client';

import { useRef, useState } from 'react';

const MAX_VENUES = 10;

// "How will it be held?" with the fields that go with the answer: one or more venues for in-person and hybrid events,
// an online link for online and hybrid events. Renders three form cells, so put it inside a .form-grid.
// "defaultVenues" is the list of venues; "defaultVenue" (one text) is still accepted for a single venue.
export default function FormatPicker({ formats, defaultFormat = 'offline', defaultVenue = '', defaultVenues = null, defaultLink = '', id = 'format' }) {
  const [format, setFormat] = useState(defaultFormat);
  const next = useRef(0);
  const start = Array.isArray(defaultVenues) && defaultVenues.length ? defaultVenues : [defaultVenue || ''];
  const [rows, setRows] = useState(() => start.map((v) => ({ k: next.current++, v })));
  const showVenue = format !== 'online';
  const showLink = format !== 'offline';
  const setValue = (k, v) => setRows((r) => r.map((x) => (x.k === k ? { ...x, v } : x)));
  const add = () => setRows((r) => (r.length >= MAX_VENUES ? r : [...r, { k: next.current++, v: '' }]));
  const remove = (k) => setRows((r) => (r.length > 1 ? r.filter((x) => x.k !== k) : [{ k, v: '' }]));
  return (
    <>
      <div>
        <label htmlFor={id}>How will it be held?</label>
        <select id={id} name="format" value={format} onChange={(e) => setFormat(e.target.value)}>
          {formats.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
        </select>
      </div>
      {showVenue ? (
        <div className="venue-box">
          <label htmlFor={`${id}_venue`}>{rows.length > 1 ? 'Venues' : 'Venue'}</label>
          {rows.map((r, i) => (
            <div className="venue-row" key={r.k}>
              <input id={i === 0 ? `${id}_venue` : undefined} name="venue" value={r.v} onChange={(e) => setValue(r.k, e.target.value)}
                aria-label={`Venue ${i + 1}`} placeholder={i === 0 ? 'Name of the place' : 'Another venue'} />
              {rows.length > 1 ? <button type="button" className="secondary small ib" title="Remove this venue" aria-label={`Remove venue ${i + 1}`} onClick={() => remove(r.k)}>✕</button> : null}
            </div>
          ))}
          {rows.length < MAX_VENUES ? <button type="button" className="secondary small venue-add" onClick={add}>+ Add another venue</button> : null}
        </div>
      ) : rows.filter((r) => r.v.trim()).map((r) => <input key={r.k} type="hidden" name="venue" value={r.v} />)}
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
