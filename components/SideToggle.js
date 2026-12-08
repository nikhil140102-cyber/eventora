'use client';

// The menu button that sits in the sidebar, just right of the logo. MobileNav does the toggling.
// When the menu is folded to icons, the menu button is replaced by a small arrow right of the logo (shown by CSS).
export default function SideToggle() {
  const toggle = () => window.dispatchEvent(new Event('eventora:menu'));
  return (
    <>
      <button type="button" className="hamb hamb-side" aria-label="Show or hide the menu" title="Show or hide the menu" onClick={toggle}>
        <span /><span /><span />
      </button>
      <button type="button" className="side-arrow" aria-label="Open the menu" title="Open the menu" onClick={toggle}>&#8250;</button>
    </>
  );
}
