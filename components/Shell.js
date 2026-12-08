import Link from 'next/link';
import Logo from '@/components/Logo.js';
import ThemeToggle from '@/components/ThemeToggle.js';
import { getCurrentUser } from '@/lib/auth.js';
import { userPermissions } from '@/lib/permissions.js';
import { logout } from '@/app/actions/auth.js';

// bare: no width limit on the page body, so a page can draw its own full-width sections (the public event page does).
export default async function Shell({ children, wide = false, bare = false }) {
  const user = await getCurrentUser();
  const perms = user ? await userPermissions(user.id) : new Set();

  const links = [];
  if (perms.has('portal.view')) links.push(['/portal', 'My events']);
  if (perms.has('dashboard.view') && !perms.has('event.edit')) links.push(['/staff', 'Event day']);
  if (perms.has('photo.upload')) links.push(['/photographer', 'Upload photos']);
  if (perms.has('event.edit')) links.push(['/admin', 'Admin']);

  return (
    <div className="login-bg">
      <header className="topbar">
        <Link href="/" className="brand">
          <Logo size={30} />
        </Link>
        <nav>
          {links.map(([href, label]) => (
            <Link key={href} href={href}>
              {label}
            </Link>
          ))}
        </nav>
        <div className="who">
          <ThemeToggle />
          {user ? (
            <>
              <Link href="/profile" title="My profile">{user.full_name || user.email}</Link>
              <form action={logout}>
                <button className="linkbtn">Log out</button>
              </form>
            </>
          ) : (
            <Link href="/login">Log in</Link>
          )}
        </div>
      </header>
      <main className={bare ? 'pub' : wide ? 'wrap wide' : 'wrap'}>{children}</main>
    </div>
  );
}
