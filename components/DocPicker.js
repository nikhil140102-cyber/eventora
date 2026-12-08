'use client';
import { useState } from 'react';

// One drop-down per guest for the kind of ID document. Kinds already uploaded are marked with a tick, and the
// View link (plus the note / reject / delete box) follows whichever kind is selected. The select posts with the upload form.
export function DocPicker({ formId, types, docs, eventId, reviewAction }) {
  const first = types.find(([k]) => docs[k]);
  const [kind, setKind] = useState(first ? first[0] : types[0][0]);
  const d = docs[kind];
  const tick = { verified: '✓✓', uploaded: '✓', rejected: '✕' };
  return (
    <>
      <td className="doc-kind">
        <select form={formId} name="doc_type" aria-label="Document type" value={kind} onChange={(e) => setKind(e.target.value)} className={docs[kind] ? 'has' : ''}>
          {types.map(([k, l]) => <option key={k} value={k}>{docs[k] ? `${tick[docs[k].status] || '✓'} ${l} (uploaded)` : l}</option>)}
        </select>
      </td>
      <td className="doc-cell">
        {d ? (
          <div className="doc-link">
            <a href={`/documents/${d.id}`} target="_blank" rel="noreferrer" title={`${d.file} · ${Math.max(1, Math.round(d.size / 1024))} KB · ${d.status}`}>View</a>
            <i className={`ddot ${d.status}`} title={d.status} />
            <details className="doc-more">
              <summary aria-label="More for this document" title="Note, reject or delete">⋯</summary>
              <form action={reviewAction}>
                <input type="hidden" name="event_id" value={eventId} />
                <input type="hidden" name="tab" value="documents" />
                <input type="hidden" name="id" value={d.id} />
                <input name="note" placeholder="Note (optional)" defaultValue={d.note || ''} />
                <div className="row" style={{ gap: 6 }}>
                  <button name="decision" value="reject" className="small secondary">Reject</button>
                  <button name="decision" value="delete" className="small danger">Delete</button>
                </div>
              </form>
            </details>
          </div>
        ) : <span className="muted small">Not uploaded</span>}
      </td>
    </>
  );
}

// A checkbox that saves as soon as it is ticked or cleared.
export function AutoCheck({ checked, label }) {
  return (
    <input
      type="checkbox"
      className="doc-check"
      defaultChecked={checked}
      aria-label={label}
      title={checked ? 'Pre-check-in done. Untick to undo.' : 'Tick once their pre-check-in documents are done'}
      onChange={(e) => e.currentTarget.form.requestSubmit()}
    />
  );
}
