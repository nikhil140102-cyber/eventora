'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, useTransition } from 'react';

const when = (ymd) => new Date(`${ymd}T00:00:00Z`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const POP_MAX = 6;

// The bell in the top bar. It shows how many due-date reminders are new, opens a list of them, and once per browser session shows the new ones in a pop-up window.
// `markSeen` is the server action that records that the person has seen some reminders (passed in by the page).
// `items` come from lib/reminders.js: { key, type, kind ('d0' today / last day | 'd1' tomorrow / soon), label, dueOn, title, sub, stage, eventTitle, href, seen }.
// A task shows its stage and due date; every other reminder (the event, a trip, a meal, a document) brings its own line of detail in `sub`.
export default function NotificationBell({ items, markSeen }) {
  const router = useRouter();
  const [, start] = useTransition();
  const [open, setOpen] = useState(false);
  const [pop, setPop] = useState(false);
  const wrap = useRef(null);
  const unseen = items.filter((i) => !i.seen);
  const digest = unseen.map((i) => i.key).sort().join('|');

  const mark = (keys) => {
    if (!keys.length) return;
    start(async () => { try { await markSeen(keys); } catch { /* the reminder simply stays new */ } router.refresh(); });
  };

  // New reminders: show the pop-up once per browser session for this set of reminders.
  useEffect(() => {
    if (!digest) { setPop(false); return; }
    let shown = '';
    try { shown = sessionStorage.getItem('eventora-reminder-popup') || ''; } catch { /* private mode: the pop-up shows on every page load */ }
    if (shown !== digest) {
      setPop(true);
      try { sessionStorage.setItem('eventora-reminder-popup', digest); } catch { /* ignore */ }
    }
  }, [digest]);

  useEffect(() => {
    if (!open && !pop) return undefined;
    const key = (e) => { if (e.key === 'Escape') { setOpen(false); setPop(false); } };
    const click = (e) => { if (open && wrap.current && !wrap.current.contains(e.target)) setOpen(false); };
    document.addEventListener('keydown', key);
    document.addEventListener('mousedown', click);
    return () => { document.removeEventListener('keydown', key); document.removeEventListener('mousedown', click); };
  }, [open, pop]);

  const row = (i, inPop) => {
    const body = (
      <>
        <span className={`rem-chip ${i.kind}`}>{i.label}</span>
        <span className="rem-main"><b>{i.title}</b><small>{i.sub ? i.sub : <>{i.eventTitle}{i.stage ? ` · ${i.stage}` : ''} · due {when(i.dueOn)}</>}</small></span>
        {!inPop && !i.seen ? <span className="rem-dot" aria-label="New" /> : null}
      </>
    );
    return (
      <li key={i.key} className={i.seen ? 'rem-row seen' : 'rem-row'}>
        {i.href ? <Link href={i.href} className="rem-link" onClick={() => { setOpen(false); setPop(false); if (!i.seen) mark([i.key]); }}>{body}</Link> : <div className="rem-link">{body}</div>}
      </li>
    );
  };

  const last = unseen.filter((i) => i.kind === 'd0');
  const soon = unseen.filter((i) => i.kind === 'd1');
  const popItems = [...last, ...soon];
  const onlyTasks = popItems.every((i) => i.type === 'task');
  const hasRequest = popItems.some((i) => i.type === 'request'); // an answer to a request is news, not a reminder for a day
  const plural = (n, one, many) => (n === 1 ? one : many);

  return (
    <div className="bell-wrap" ref={wrap}>
      <button type="button" className="bell-btn" aria-label={unseen.length ? `Notifications, ${unseen.length} new` : 'Notifications'} title="Notifications" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9.5a6 6 0 0 1 12 0c0 4.6 1.8 6 1.8 6H4.2S6 14.1 6 9.5z" /><path d="M10 19a2.1 2.1 0 0 0 4 0" /></svg>
        {unseen.length ? <span className="bell-n" aria-hidden="true">{unseen.length > 99 ? '99+' : unseen.length}</span> : null}
      </button>
      {open ? (
        <div className="bell-panel" role="region" aria-label="Reminders">
          <div className="bell-head">
            <b>Reminders</b>
            {unseen.length ? <button type="button" className="linkbtn" onClick={() => mark(unseen.map((i) => i.key))}>Mark all as read</button> : null}
          </div>
          {items.length === 0 ? (
            <p className="bell-empty">Nothing is coming up. Reminders for your tasks, the event, your travel, your meals and your documents show up here a day ahead and again on the day.</p>
          ) : (
            <ul className="rem-list">{items.map((i) => row(i, false))}</ul>
          )}
        </div>
      ) : null}
      {pop && popItems.length ? (
        <div className="confirm-back rem-back" onClick={() => setPop(false)}>
          <div className="confirm rem-pop" role="dialog" aria-modal="true" aria-labelledby="rem-t" onClick={(e) => e.stopPropagation()}>
            <div className="rem-pop-ic" aria-hidden="true">
              <svg viewBox="0 0 24 24"><path d="M6 9.5a6 6 0 0 1 12 0c0 4.6 1.8 6 1.8 6H4.2S6 14.1 6 9.5z" /><path d="M10 19a2.1 2.1 0 0 0 4 0" /></svg>
            </div>
            <h3 id="rem-t">{hasRequest
              ? `${popItems.length} new ${plural(popItems.length, 'notification', 'notifications')}`
              : onlyTasks
              ? (last.length ? `${last.length} task${last.length === 1 ? ' is' : 's are'} due today` : `${soon.length} task${soon.length === 1 ? ' is' : 's are'} due tomorrow`)
              : (last.length ? `${last.length} ${plural(last.length, 'reminder', 'reminders')} for today` : `${soon.length} ${plural(soon.length, 'reminder', 'reminders')} for tomorrow`)}</h3>
            <p>{hasRequest ? 'Open one to see the details.' : last.length && soon.length ? `${soon.length} more ${soon.length === 1 ? 'is' : 'are'} coming tomorrow.` : onlyTasks ? 'Open the plan to finish or reschedule.' : 'Open one to see the details.'}</p>
            <ul className="rem-list">{popItems.slice(0, POP_MAX).map((i) => row(i, true))}</ul>
            {popItems.length > POP_MAX ? <p className="rem-more">and {popItems.length - POP_MAX} more in the bell</p> : null}
            <div className="confirm-btns">
              <button type="button" className="secondary" onClick={() => { setPop(false); setOpen(true); }}>See all</button>
              <button type="button" autoFocus onClick={() => { setPop(false); mark(unseen.map((i) => i.key)); }}>Got it</button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
