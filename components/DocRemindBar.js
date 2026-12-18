'use client';

import { useEffect, useRef, useState } from 'react';

const SEL = 'input[name="guest_id"][form="remind-form"]';

// The strip above the Documents list: tick people, then send the document reminder to them with one button.
// The tick boxes sit in the list (they belong to the form with id "remind-form"); this strip only counts them and offers shortcuts.
export default function DocRemindBar() {
  const [n, setN] = useState(0);
  const [total, setTotal] = useState(0);
  const all = useRef(null);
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
  const setBoxes = (fn) => { document.querySelectorAll(SEL).forEach((x) => { x.checked = fn(x); }); count(); };
  return (
    <div className="remind-bar">
      <label className="remind-all"><input ref={all} type="checkbox" checked={total > 0 && n === total} disabled={!total} onChange={(e) => setBoxes(() => e.target.checked)} /> Select all</label>
      <button type="button" className="secondary small" style={{ marginTop: 0 }} onClick={() => setBoxes((x) => x.dataset.missing === '1')}>Tick people with nothing uploaded</button>
      <span className="muted small" aria-live="polite">{n} selected</span>
      <button type="submit" form="remind-form" className="small" style={{ marginTop: 0, marginLeft: 'auto' }} disabled={!n}>Email reminder to selected{n ? ` (${n})` : ''}</button>
    </div>
  );
}
