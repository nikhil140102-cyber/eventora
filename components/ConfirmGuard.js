'use client';
import { useEffect, useRef, useState } from 'react';

// One pop-up for every destructive button in the app. Any submit button that is styled "danger", or that carries
// data-confirm="message", asks "Are you sure?" first. It works for every page without touching each form.
//   <button className="danger" data-confirm="Delete this event and everything in it?" data-confirm-label="Delete event">
function nameOf(btn) {
  const row = btn.closest('tr');
  if (row) {
    const cell = [...row.querySelectorAll('td')].map((td) => (td.querySelector('input:not([type=hidden]):not([type=checkbox])')?.value || td.textContent || '').trim()).find((t) => t && t.length > 1);
    if (cell) return cell.slice(0, 60);
  }
  const task = btn.closest('.task, .stage');
  const inp = task && task.querySelector('input[name=title], input[name=name]');
  if (inp && inp.value) return inp.value.trim().slice(0, 60);
  return '';
}

export default function ConfirmGuard() {
  const [ask, setAsk] = useState(null);
  const skip = useRef(false);
  const cancelRef = useRef(null);

  useEffect(() => {
    const onSubmit = (e) => {
      if (skip.current) { skip.current = false; return; }
      const btn = e.submitter;
      if (!btn || !(btn.dataset.confirm !== undefined || btn.classList.contains('danger'))) return;
      e.preventDefault(); e.stopPropagation();
      const verb = (btn.dataset.confirmLabel || btn.textContent || btn.title || 'Continue').trim();
      const what = nameOf(btn);
      setAsk({
        form: e.target, btn, verb,
        title: btn.dataset.confirmTitle || (what ? `${verb} "${what}"?` : `${verb}?`),
        msg: btn.dataset.confirm || 'This cannot be undone.',
      });
    };
    document.addEventListener('submit', onSubmit, true);
    return () => document.removeEventListener('submit', onSubmit, true);
  }, []);

  useEffect(() => {
    if (!ask) return undefined;
    cancelRef.current?.focus();
    const onKey = (e) => { if (e.key === 'Escape') setAsk(null); };
    window.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = ''; };
  }, [ask]);

  if (!ask) return null;
  const go = () => {
    const { form, btn } = ask;
    setAsk(null);
    skip.current = true;
    try { form.requestSubmit(btn); } catch { skip.current = false; }
  };
  return (
    <div className="confirm-back" onClick={() => setAsk(null)}>
      <div className="confirm" role="alertdialog" aria-modal="true" aria-labelledby="cf-t" aria-describedby="cf-m" onClick={(e) => e.stopPropagation()}>
        <div className="confirm-ic" aria-hidden="true">!</div>
        <h3 id="cf-t">{ask.title}</h3>
        <p id="cf-m">{ask.msg}</p>
        <div className="confirm-btns">
          <button type="button" ref={cancelRef} className="secondary" onClick={() => setAsk(null)}>Cancel</button>
          <button type="button" className="danger solid" onClick={go}>{ask.verb.length > 24 ? 'Yes, continue' : `Yes, ${ask.verb.charAt(0).toLowerCase()}${ask.verb.slice(1)}`}</button>
        </div>
      </div>
    </div>
  );
}
