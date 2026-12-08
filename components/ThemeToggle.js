'use client';

import { useEffect, useState } from 'react';

// Sun / moon button. The choice is kept in this browser (localStorage) and applied before the page paints by the small script in app/layout.js.
export default function ThemeToggle() {
  const [theme, setTheme] = useState('light');
  useEffect(() => { setTheme(document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light'); }, []);
  const flip = () => {
    const root = document.documentElement;
    const next = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    root.classList.add('theme-anim');
    root.setAttribute('data-theme', next);
    try { localStorage.setItem('eventora-theme', next); } catch { /* private mode: the choice lasts for this visit */ }
    setTheme(next);
    setTimeout(() => root.classList.remove('theme-anim'), 600);
  };
  const toDark = theme !== 'dark';
  return (
    <button type="button" className="theme-toggle" onClick={flip} aria-label={toDark ? 'Switch to dark mode' : 'Switch to light mode'} title={toDark ? 'Dark mode' : 'Light mode'}>
      <svg className="sun" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4.2" /><path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M5.5 18.5l1.7-1.7M16.8 7.2l1.7-1.7" /></svg>
      <svg className="moon" viewBox="0 0 24 24" aria-hidden="true"><path d="M20.5 14.2A8.6 8.6 0 0 1 9.8 3.5a8.6 8.6 0 1 0 10.7 10.7z" /><path d="M16.5 4.2v2.2M15.4 5.3h2.2" /></svg>
    </button>
  );
}
