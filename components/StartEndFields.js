'use client';

import { useState } from 'react';

// The "Starts" and "Ends" boxes of an event. The calendar for "Ends" does not offer any moment before the start you chose,
// and moves with it when you change the start. Renders two form cells, so put it inside a .form-grid or a wrapping div.
export default function StartEndFields({ defaultStarts = '', defaultEnds = '', startsLabel = 'Starts', endsLabel = 'Ends' }) {
  const [starts, setStarts] = useState(defaultStarts);
  return (
    <>
      <div><label htmlFor="starts_at">{startsLabel}</label>
        <input id="starts_at" name="starts_at" type="datetime-local" defaultValue={defaultStarts} onChange={(e) => setStarts(e.target.value)} /></div>
      <div><label htmlFor="ends_at">{endsLabel}</label>
        <input id="ends_at" name="ends_at" type="datetime-local" min={starts || undefined} defaultValue={defaultEnds} /></div>
    </>
  );
}
