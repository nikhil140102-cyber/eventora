'use client';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Pencil } from '@/components/icons.js';

// Edit button for a table row. The row's fields stay read-only in the table. Pressing the button opens a pop-up with the same
// details; Save posts the pop-up's fields through the row's own form, Cancel (or Esc) closes it and changes nothing.
const FIELD = 'input[form]:not(.bulk-pick), select[form], textarea[form]'; // the tick boxes of bulk editing (.bulk-pick) stay live, they are not part of the row's pop-up

export default function RowEdit({ row = 'tr' }) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [formId, setFormId] = useState('');
  const btn = useRef(null);
  const holder = useRef(null);
  const tr = () => btn.current && btn.current.closest(row);
  const originals = () => (tr() ? [...tr().querySelectorAll(FIELD)].filter((c) => c.type !== 'hidden') : []);

  // The table row itself is always read-only.
  useEffect(() => { const t = tr(); if (t) t.classList.add('ro'); originals().forEach((c) => { c.disabled = true; }); }, []);
  // The pop-up closes once the row's form is sent (the page then shows the saved row).
  useEffect(() => {
    const f = btn.current && btn.current.closest('form'); if (!f) return undefined;
    const done = () => setTimeout(() => setOpen(false), 0);
    f.addEventListener('submit', done); return () => f.removeEventListener('submit', done);
  }, []);
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = ''; };
  }, [open]);

  function start() {
    const t = tr(); if (!t) return;
    const f = btn.current.closest('form');
    setFormId(f ? f.getAttribute('id') || '' : '');
    const firstCtl = originals().find((c) => c.tagName !== 'SELECT' && c.type !== 'checkbox' && c.value);
    const first = t.querySelector('td'); const txt = first ? first.innerText.split('\n')[0].trim() : '';
    setTitle((firstCtl ? String(firstCtl.value) : txt).slice(0, 60));
    setOpen(true);
  }

  // Build the pop-up's fields from the row: one labelled copy of each field, named and linked to the same form.
  useEffect(() => {
    const box = holder.current; const t = tr(); if (!open || !box || !t) return;
    box.innerHTML = '';
    const heads = [...(t.closest('table')?.querySelectorAll('thead th') || [])].map((h) => h.innerText.trim());
    let n = 0;
    originals().forEach((orig) => {
      const cell = orig.closest('td'); const idx = cell ? [...t.children].indexOf(cell) : -1;
      const several = cell ? [...cell.querySelectorAll(FIELD)].filter((x) => x.type !== 'hidden').length > 1 : false;
      const hint = orig.getAttribute('aria-label') || orig.getAttribute('placeholder') || orig.name.replace(/_/g, ' ');
      const text = orig.getAttribute('data-label') || ((idx >= 0 && heads[idx] ? heads[idx] : hint) + (several && idx >= 0 && heads[idx] && hint ? ` (${hint})` : ''));
      const copy = orig.cloneNode(true);
      copy.disabled = false; copy.id = `re-${Date.now()}-${n++}`;
      if (orig.hasAttribute('data-modal-only')) { copy.style.display = ''; copy.removeAttribute('data-modal-only'); copy.removeAttribute('data-heading'); } // a field kept out of the table and offered only here
      if (copy.type === 'checkbox' || copy.type === 'radio') copy.checked = orig.checked;
      else if (copy.tagName === 'SELECT') copy.selectedIndex = orig.selectedIndex;
      else copy.value = orig.value;
      const heading = orig.getAttribute('data-heading');
      if (heading && !box.querySelector(`[data-sub="${heading.slice(0, 20)}"]`)) { const sub = document.createElement('div'); sub.className = 'modal-field wide'; sub.setAttribute('data-sub', heading.slice(0, 20)); sub.innerHTML = '<b></b>'; sub.firstChild.textContent = heading; box.appendChild(sub); } // a heading above a group of fields that exist only in this window
      const wrap = document.createElement('div'); wrap.className = `modal-field${copy.tagName === 'TEXTAREA' || orig.hasAttribute('data-wide') || /details|notes|address|description/i.test(`${text} ${orig.name}`) ? ' wide' : ''}`;
      const lab = document.createElement('label'); lab.htmlFor = copy.id; lab.textContent = copy.type === 'checkbox' && orig.getAttribute('aria-label') ? orig.getAttribute('aria-label') : text;
      if (copy.type === 'checkbox') { wrap.className += ' tick'; wrap.appendChild(copy); wrap.appendChild(lab); } else { wrap.appendChild(lab); wrap.appendChild(copy); }
      box.appendChild(wrap);
    });
    const firstField = box.querySelector('input:not([type=checkbox]), select, textarea'); if (firstField) firstField.focus();
  }, [open]);

  return (
    <>
      <button ref={btn} type="button" className="small ib" title="Edit" aria-label="Edit" onClick={start}><Pencil /></button>
      {open ? createPortal(
        <div className="modal-back" onMouseDown={(e) => { if (e.target === e.currentTarget) setOpen(false); }}>
          <div className="modal" role="dialog" aria-modal="true" aria-label={`Edit ${title}`}>
            <div className="modal-head"><b>Edit{title ? `: ${title}` : ''}</b><button type="button" className="ib small secondary" aria-label="Close" onClick={() => setOpen(false)}>×</button></div>
            <div className="modal-fields" ref={holder} />
            <div className="modal-actions">
              <button type="button" className="secondary" onClick={() => setOpen(false)}>Cancel</button>
              <button type="submit" form={formId || undefined}>Save</button>
            </div>
          </div>
        </div>,
        document.body
      ) : null}
    </>
  );
}
