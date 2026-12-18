'use client';

import { useEffect, useRef, useState } from 'react';

// The bulk-edit strip above a table: tick rows, choose what to change, press the button, and every ticked row changes at once.
// The tick boxes sit in the table rows (<input type="checkbox" name="ids" value={id} form={formId} className="bulk-pick">); this form only counts them,
// offers Select all, and carries the fields (the children) to the server action. Fields left on "No change" (or empty) are not changed.
//   formId   the id of this form, the same as the `form` of every tick box
//   action   the server action that applies the change (it checks the permission itself)
//   noun     what the rows are, for the button ("contact", "person", "entry")
export default function BulkBar({ formId, action, noun = 'row', nounMany = `${noun}s`, title = 'Edit many at once', children }) {
  const [n, setN] = useState(0);
  const [total, setTotal] = useState(0);
  const [open, setOpen] = useState(false);
  const all = useRef(null);
  const SEL = `input[name="ids"][form="${formId}"]`;
  const count = () => {
    const boxes = [...document.querySelectorAll(SEL)];
    setTotal(boxes.length);
    setN(boxes.filter((x) => x.checked).length);
  };
  useEffect(() => {
    count();
    const on = (e) => { if (e.target?.matches?.(SEL)) count(); };
    document.addEventListener('change', on);
    return () => document.removeEventListener('change', on);
  }, []);
  useEffect(() => { if (all.current) all.current.indeterminate = n > 0 && n < total; }, [n, total]);
  useEffect(() => { if (n > 0) setOpen(true); }, [n]);
  const setBoxes = (checked) => { document.querySelectorAll(SEL).forEach((x) => { x.checked = checked; }); count(); };
  return (
    <form id={formId} action={action} className="bulk-bar">
      <div className="bulk-head">
        <label className="remind-all"><input ref={all} type="checkbox" checked={total > 0 && n === total} disabled={!total} onChange={(e) => setBoxes(e.target.checked)} aria-label={`Select all ${nounMany}`} /> Select all</label>
        <span className="muted small" aria-live="polite">{n ? `${n} ${n === 1 ? noun : nounMany} selected` : `Tick ${nounMany} to change them together`}</span>
        <button type="button" className="secondary small" style={{ marginTop: 0, marginLeft: 'auto' }} aria-expanded={open} onClick={() => setOpen((v) => !v)}>{open ? 'Hide' : title}</button>
      </div>
      <div className="bulk-body" hidden={!open}>
        <div className="bulk-fields">{children}</div>
        <div className="bulk-go">
          <button type="submit" className="small" style={{ marginTop: 0 }} disabled={!n}>{n ? `Change ${n} ${n === 1 ? noun : nounMany}` : 'Tick rows first'}</button>
          {n ? <button type="button" className="secondary small" style={{ marginTop: 0 }} onClick={() => setBoxes(false)}>Clear ticks</button> : null}
          <span className="muted xs">Boxes left on &quot;No change&quot; or empty stay as they are.</span>
        </div>
      </div>
    </form>
  );
}
