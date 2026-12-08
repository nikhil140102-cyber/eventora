'use client';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { usePathname } from 'next/navigation';

// The menu button (top bar on a phone; on a computer it sits in the sidebar, see SideToggle). On a phone it slides the sidebar in over the page; on a computer it shrinks the
// sidebar to icons and back (like YouTube) and remembers the choice. It only toggles classes on <body>; the CSS does the rest.
const MOBILE = '(max-width: 900px)';

export default function MobileNav() {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const [mini, setMini] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setReady(true);
    try { setMini(localStorage.getItem('eventora.sidebar') === 'mini'); } catch { /* storage can be blocked */ }
  }, []);
  useEffect(() => { setOpen(false); }, [path]);
  useEffect(() => { document.body.classList.toggle('side-mini', mini); }, [mini]);
  useEffect(() => {
    document.body.classList.toggle('nav-open', open);
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('keydown', onKey); document.body.classList.remove('nav-open'); };
  }, [open]);
  useEffect(() => () => document.body.classList.remove('side-mini'), []);

  const click = () => {
    if (window.matchMedia(MOBILE).matches) { setOpen((o) => !o); return; }
    setMini((m) => {
      try { localStorage.setItem('eventora.sidebar', m ? 'full' : 'mini'); } catch { /* ignore */ }
      return !m;
    });
  };

  // The sidebar's own button (SideToggle, next to the logo) asks this component to do the toggling.
  useEffect(() => {
    window.addEventListener('eventora:menu', click);
    return () => window.removeEventListener('eventora:menu', click);
  });

  return (
    <>
      <button type="button" className="hamb hamb-top" aria-label="Show or hide the menu" aria-expanded={open || !mini} onClick={click}>
        <span /><span /><span />
      </button>
      {/* portal: .top has its own stacking context and blur, which would trap a fixed scrim */}
      {ready ? createPortal(<div className="scrim" onClick={() => setOpen(false)} aria-hidden="true" />, document.body) : null}
    </>
  );
}
