'use client';
import { useEffect } from 'react';

// "The app is working" feedback for every page, without touching each form or link.
//   - A button that submits a form shows a spinner until the action is done, then flashes a tick. A second click or a second
//     Enter on the same form is ignored while it is busy, so a slow database can never save the same thing twice.
//   - A thin progress bar runs along the top while the app waits for the server (a form action or a page change).
//   - After a click on a link the page dims a little until the next page arrives.
// Nothing here changes what a form sends. It only watches submit events, link clicks and the app's own requests to the server.
// The look is in app/globals.css (search for "Busy feedback"). Reduced-motion users get no animation except the spinner itself.

const SHOW_AFTER = 150;     // ms: quick actions never flash a spinner
const QUIET = 450;          // ms of no requests and no page changes before an action counts as finished
const NO_REQUEST = 2500;    // ms: a form action that never asks the server is released
const NATIVE_CAP = 8000;    // ms: a plain browser form (a download or a full page load) is released
const HARD_CAP = 60000;     // ms: nothing stays busy longer than this

const hasHeader = (input, init, name) => {
  try {
    const h = (init && init.headers) || (typeof Request !== 'undefined' && input instanceof Request ? input.headers : null);
    if (!h) return false;
    if (typeof Headers !== 'undefined' && h instanceof Headers) return h.has(name);
    if (Array.isArray(h)) return h.some((p) => String(p[0]).toLowerCase() === name);
    return Object.keys(h).some((k) => k.toLowerCase() === name);
  } catch { return false; }
};

export default function Feedback() {
  useEffect(() => {
    const root = document.documentElement;
    const entries = new Set();        // what is busy right now: { kind: 'form' | 'link', ... }
    let inflight = 0;                 // requests to the server that the app is waiting for (form actions and page changes)
    let requests = 0;                 // how many such requests have been made so far
    let lastActivity = Date.now();
    let timer = null;

    const touch = () => { lastActivity = Date.now(); };
    const mo = new MutationObserver(touch);
    mo.observe(document.body, { childList: true, subtree: true });

    // ---- the app's requests to the server
    const origFetch = window.fetch;
    if (origFetch && !origFetch.__feedback) {
      const wrapped = function (input, init) {
        const tracked = hasHeader(input, init, 'next-action') || (hasHeader(input, init, 'rsc') && !hasHeader(input, init, 'next-router-prefetch'));
        if (!tracked) return origFetch.apply(this, arguments);
        inflight += 1; requests += 1; touch(); refresh();
        const done = () => { inflight = Math.max(0, inflight - 1); touch(); refresh(); };
        let p;
        try { p = origFetch.apply(this, arguments); } catch (err) { done(); throw err; }
        p.then(done, done);
        return p;
      };
      wrapped.__feedback = true;
      window.fetch = wrapped;
    }

    function refresh() {
      root.classList.toggle('fb-busy', inflight > 0 || entries.size > 0);
      root.classList.toggle('fb-nav', [...entries].some((x) => x.kind === 'link'));
      if (entries.size && !timer) timer = setInterval(tick, 100);
      if (!entries.size && timer) { clearInterval(timer); timer = null; }
    }

    function release(x, ok) {
      if (!entries.has(x)) return;
      entries.delete(x);
      if (x.link) x.link.removeAttribute('data-pending');
      if (x.kind === 'form') {
        delete x.form.dataset.fbBusy;
        const b = x.btn;
        if (b) {
          b.removeAttribute('data-busy'); b.removeAttribute('data-busy-show'); b.removeAttribute('aria-busy'); b.style.removeProperty('--fb-c');
          if (ok && b.isConnected && x.shown) { b.setAttribute('data-done', ''); setTimeout(() => b.removeAttribute('data-done'), 900); }
        }
      }
      refresh();
    }

    function tick() {
      const now = Date.now();
      entries.forEach((x) => {
        const age = now - x.t0;
        if (x.btn && !x.shown && age > SHOW_AFTER) {
          x.shown = true;
          if (x.btn.isConnected) x.btn.setAttribute('data-busy-show', '');
        }
        const moved = window.location.href !== x.href;
        if (age > HARD_CAP) return release(x, false);
        if (moved) { if (!x.movedAt) x.movedAt = now; if (now - x.movedAt > 200) release(x, true); return undefined; }
        if (x.native) { if (age > NATIVE_CAP) release(x, false); return undefined; }
        const asked = requests > x.req0;
        if (!asked && age > NO_REQUEST) return release(x, false);
        if (asked && inflight === 0 && age > 700 && now - lastActivity > QUIET) release(x, true);
        return undefined;
      });
    }

    // ---- a second submit of a busy form is ignored (window capture runs before React and the confirm pop-up)
    const guard = (e) => {
      const f = e.target;
      if (f && f.dataset && f.dataset.fbBusy) { e.preventDefault(); e.stopImmediatePropagation(); }
    };

    // ---- a form was sent (runs after the confirm pop-up's own listener, so a cancelled submit is skipped)
    const onSubmit = (e) => {
      const form = e.target;
      if (e.defaultPrevented || !form || form.tagName !== 'FORM' || form.dataset.fbBusy) return;
      if (form.target && form.target !== '_self') return;
      const btn = e.submitter || form.querySelector('button[type=submit], button:not([type]), input[type=submit]');
      // a form that runs a server action: a page the server rendered carries hidden $ACTION inputs, a page React drew in the browser
      // (after any client-side page change) carries a javascript: placeholder as the form's action instead
      const action = !!form.querySelector('input[name^="$ACTION"]') || /^\s*javascript:/i.test(form.getAttribute('action') || '');
      const x = { kind: 'form', form, btn: btn && btn.tagName === 'BUTTON' ? btn : null, t0: Date.now(), req0: requests, href: window.location.href, native: !action, shown: false };
      if (x.btn) {
        try { x.btn.style.setProperty('--fb-c', getComputedStyle(x.btn).color); } catch { /* the spinner then uses its default colour */ }
        x.btn.setAttribute('data-busy', ''); x.btn.setAttribute('aria-busy', 'true');
      }
      form.dataset.fbBusy = '1';
      entries.add(x); refresh();
      // a plain form that the page itself handled (and stopped) is not a request to the server
      if (!action) setTimeout(() => { if (e.defaultPrevented) release(x, false); }, 0);
    };

    // ---- a link was pressed: the bar runs and the page dims until the next page is in
    const onClick = (e) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
      if (!a || (a.target && a.target !== '_self') || a.hasAttribute('download') || a.dataset.noProgress !== undefined) return;
      let u;
      try { u = new URL(a.href, window.location.href); } catch { return; }
      if (u.origin !== window.location.origin || !/^https?:$/.test(u.protocol)) return;
      if (u.pathname === window.location.pathname && u.search === window.location.search) return; // same page, or only a #hash
      const x = { kind: 'link', link: a, t0: Date.now(), req0: requests, href: window.location.href, native: false };
      a.setAttribute('data-pending', '');
      entries.add(x); refresh();
    };

    window.addEventListener('submit', guard, true);
    document.addEventListener('submit', onSubmit, true);
    document.addEventListener('click', onClick);
    // the browser's back and forward buttons and a page restored from the cache must never leave anything busy
    const clear = () => { [...entries].forEach((x) => release(x, false)); };
    window.addEventListener('pageshow', clear);
    window.addEventListener('popstate', clear);
    return () => {
      window.removeEventListener('submit', guard, true);
      document.removeEventListener('submit', onSubmit, true);
      document.removeEventListener('click', onClick);
      window.removeEventListener('pageshow', clear);
      window.removeEventListener('popstate', clear);
      mo.disconnect(); if (timer) clearInterval(timer);
    };
  }, []);

  return <div id="fb-bar" aria-hidden="true"><i /></div>;
}
