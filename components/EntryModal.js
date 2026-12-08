'use client';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Pencil, Plus } from '@/components/icons.js';

// A pop-up for adding or editing one entry. The form itself (children) is drawn by the page on the server and kept in the page, hidden
// until the button is pressed. Pass the id of that form as formId so the Save button here submits it. Cancel, Esc, x and a click outside close it.
export default function EntryModal({ title, formId, trigger = 'add', label = 'Add', saveLabel = 'Save', children }) {
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const box = useRef(null);

  // Once in the browser the pop-up moves out to the page body, so no table cell, sticky column or card can cut it or paint over it.
  useEffect(() => { setMounted(true); }, []);
  useEffect(() => {
    const el = box.current; if (!el) return undefined;
    const done = () => setTimeout(() => setOpen(false), 0);
    el.addEventListener('submit', done); return () => el.removeEventListener('submit', done);
  }, [mounted]);
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    const first = box.current && box.current.querySelector('input:not([type=hidden]):not([type=checkbox]), select, textarea'); if (first) first.focus();
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = ''; };
  }, [open]);

  const layer = (
      <div ref={box} className="modal-back" style={open ? undefined : { display: 'none' }} onMouseDown={(e) => { if (e.target === e.currentTarget) setOpen(false); }}>
        <div className="modal" role="dialog" aria-modal="true" aria-label={title}>
          <div className="modal-head"><b>{title}</b><button type="button" className="ib small secondary" aria-label="Close" onClick={() => setOpen(false)}>×</button></div>
          <div className="modal-body">{children}</div>
          <div className="modal-actions">
            <button type="button" className="secondary" onClick={() => setOpen(false)}>Cancel</button>
            <button type="submit" form={formId}>{saveLabel}</button>
          </div>
        </div>
      </div>
  );

  return (
    <>
      {trigger === 'add'
        ? <button type="button" className="small add-btn" onClick={() => setOpen(true)}><Plus /> {label}</button>
        : <button type="button" className="small ib" title="Edit" aria-label="Edit" onClick={() => setOpen(true)}><Pencil /></button>}
      {mounted ? createPortal(layer, document.body) : layer}
    </>
  );
}
