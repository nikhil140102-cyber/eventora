'use client';
import { useEffect } from 'react';

// Small helper for the Public page editor, whose blocks fold away to keep the page short:
// - opens the folded block (and item) a link or redirect points at (the part after # in the address), and scrolls to it;
// - makes the "+ Add" buttons open and close their form (a button with data-reveal="<id>" toggles the <details id="<id>">);
// - closes the add forms again after a save (the page reloads with the new content).
// `k` changes on every render of the page, which re-runs the effect after a save.
export default function PpOpen({ k }) {
  useEffect(() => {
    const openUp = (el) => { for (let n = el; n; n = n.parentElement) if (n.tagName === 'DETAILS') n.open = true; };
    const target = () => { try { return document.getElementById(decodeURIComponent(location.hash.slice(1))); } catch { return null; } };
    const t = target();
    document.querySelectorAll('.pp-addbox[open]').forEach((b) => { if (!t || !b.contains(t)) b.open = false; });
    document.querySelectorAll('[data-reveal]').forEach((b) => { const box = document.getElementById(b.dataset.reveal); if (box) b.setAttribute('aria-expanded', String(box.open)); });
    if (t) { openUp(t); requestAnimationFrame(() => t.scrollIntoView({ block: 'start' })); }

    const onHash = () => { const x = target(); if (x) { openUp(x); x.scrollIntoView({ block: 'start' }); } };
    const onClick = (ev) => {
      const b = ev.target.closest?.('[data-reveal]');
      if (b) {
        const box = document.getElementById(b.dataset.reveal);
        if (box) {
          box.open = !box.open;
          document.querySelectorAll(`[data-reveal="${b.dataset.reveal}"]`).forEach((x) => x.setAttribute('aria-expanded', String(box.open)));
          if (box.open) box.querySelector('input:not([type=hidden]), textarea, select')?.focus();
        }
        return;
      }
      const a = ev.target.closest?.('a.subtab[href^="#"]');
      if (a) { const x = document.getElementById(a.getAttribute('href').slice(1)); if (x) openUp(x); }
    };
    window.addEventListener('hashchange', onHash);
    document.addEventListener('click', onClick);
    return () => { window.removeEventListener('hashchange', onHash); document.removeEventListener('click', onClick); };
  }, [k]);
  return null;
}
