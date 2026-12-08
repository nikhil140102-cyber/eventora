'use client';
import { useEffect, useState } from 'react';
import Ico from './Ico.js';

// "Open full screen": the QR pass on a plain white screen, easy to scan at the desk. Escape or the button closes it.
export default function FullPass({ name, event, children }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = ''; };
  }, [open]);
  return (
    <>
      <button type="button" className="pt-btn pt-sec pt-full" onClick={() => setOpen(true)}><Ico n="expand" size={17} /> Open full screen</button>
      {open ? (
        <div className="pt-fs" role="dialog" aria-modal="true" aria-label="Your check-in pass">
          <button type="button" className="pt-fs-x" onClick={() => setOpen(false)} aria-label="Close"><Ico n="x" size={22} /></button>
          <div className="pt-fs-qr">{children}</div>
          <b>{name}</b>
          <span>{event}</span>
          <small>Show this at the registration desk</small>
        </div>
      ) : null}
    </>
  );
}
