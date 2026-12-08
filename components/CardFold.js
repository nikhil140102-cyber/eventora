'use client';
import { useEffect } from 'react';

// Every card with a heading can be folded: click the heading, or the arrow at its right (drawn by CSS, see "card folding" in globals.css).
// Nothing is added to the page; a folded card just gets the class "folded".
const HEAD = 'h2, h3, .toolbar, .stage-head';
const SKIP = 'a, button, input, select, textarea, label, summary, option, [contenteditable]';

export default function CardFold() {
  useEffect(() => {
    const onClick = (e) => {
      const t = e.target;
      if (!(t instanceof Element) || t.closest(SKIP)) return;
      const card = t.closest('.card');
      const head = card && card.firstElementChild;
      if (!card || !head || !head.matches(HEAD) || !head.contains(t) || head.matches('form')) return;
      if (window.getSelection && String(window.getSelection()).length > 0) return; // selecting text is not a click to fold
      card.classList.toggle('folded');
    };
    document.addEventListener('click', onClick);
    return () => document.removeEventListener('click', onClick);
  }, []);
  return null;
}
