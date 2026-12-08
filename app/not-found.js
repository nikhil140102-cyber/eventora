import Link from 'next/link';
import Shell from '@/components/Shell.js';

export const metadata = { title: 'Page not found · Eventora' };

export default function NotFound() {
  return (
    <Shell>
      <div className="card narrow notice-page">
        <p className="big-code">404</p>
        <h1>We could not find that page</h1>
        <p className="muted">The link may be old, or the event may have been removed. Check the address, or head back to the start.</p>
        <div className="btn-row">
          <Link className="btn" href="/">Go home</Link>
          <Link className="btn secondary" href="/login">Log in</Link>
        </div>
      </div>
    </Shell>
  );
}
