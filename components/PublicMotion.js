'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

// The motion on the public pages (the events home page and each event's page). Nothing here is needed to read or use the page:
// without JavaScript, or for people who prefer reduced motion, everything is simply shown.
//  - things below the fold fade and rise as they come into view (anything already on screen is shown at once)
//  - event cards tilt toward the pointer and carry a soft spotlight
//  - the banner drifts with the pointer and the scroll
//  - a card or link marked data-fx fades the page out for a moment before the next page opens
const REVEAL = '.rv, .ev-facts, .ev-sec, .ev-slot, .ev-day, .ev-person, .ev-venue, .ev-reg, .ev-foot';

export default function PublicMotion() {
  const router = useRouter();
  useEffect(() => {
    const root = document.documentElement;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const undo = () => root.classList.remove('leaving');
    undo();
    if (reduce) return undefined;
    root.classList.add('js-motion');

    // Fade and rise on scroll.
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
    }, { threshold: 0.12, rootMargin: '0px 0px -6% 0px' });
    const vh = window.innerHeight;
    let n = 0;
    document.querySelectorAll(REVEAL).forEach((el) => {
      el.classList.add('rv');
      if (el.getBoundingClientRect().top < vh * 0.92) el.classList.add('in');
      else { el.style.setProperty('--rd', `${(n++ % 4) * 70}ms`); io.observe(el); }
    });

    // Cards tilt toward the pointer.
    const cleanups = [];
    document.querySelectorAll('.pc').forEach((c) => {
      const move = (e) => {
        const r = c.getBoundingClientRect();
        const x = (e.clientX - r.left) / r.width; const y = (e.clientY - r.top) / r.height;
        c.style.setProperty('--mx', `${x * 100}%`); c.style.setProperty('--my', `${y * 100}%`);
        c.style.setProperty('--rx', `${((0.5 - y) * 6).toFixed(2)}deg`); c.style.setProperty('--ry', `${((x - 0.5) * 8).toFixed(2)}deg`);
      };
      const leave = () => { c.style.setProperty('--rx', '0deg'); c.style.setProperty('--ry', '0deg'); };
      c.addEventListener('pointermove', move); c.addEventListener('pointerleave', leave);
      cleanups.push(() => { c.removeEventListener('pointermove', move); c.removeEventListener('pointerleave', leave); });
    });

    // The banner follows the pointer a little and drifts as the page scrolls.
    const hero = document.querySelector('.hx');
    let raf = 0;
    if (hero) {
      const px = (e) => {
        const r = hero.getBoundingClientRect();
        hero.style.setProperty('--px', (((e.clientX - r.left) / r.width) - 0.5).toFixed(3));
        hero.style.setProperty('--py', (((e.clientY - r.top) / r.height) - 0.5).toFixed(3));
      };
      const sc = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => hero.style.setProperty('--sy', String(Math.min(window.scrollY, 700)))); };
      hero.addEventListener('pointermove', px); window.addEventListener('scroll', sc, { passive: true });
      cleanups.push(() => { hero.removeEventListener('pointermove', px); window.removeEventListener('scroll', sc); cancelAnimationFrame(raf); });
    }

    // A moment of fade-out before another page opens.
    const click = (e) => {
      const a = e.target.closest?.('a[data-fx]');
      if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || a.target === '_blank') return;
      const href = a.getAttribute('href');
      if (!href || href.startsWith('#')) return;
      e.preventDefault();
      root.classList.add('leaving');
      setTimeout(() => router.push(href), 230);
    };
    document.addEventListener('click', click, true);
    window.addEventListener('pageshow', undo);

    return () => {
      io.disconnect(); cleanups.forEach((f) => f());
      document.removeEventListener('click', click, true); window.removeEventListener('pageshow', undo);
      root.classList.remove('js-motion');
      root.classList.remove('leaving');
    };
  }, [router]);
  return null;
}
