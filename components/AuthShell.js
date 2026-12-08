import Link from 'next/link';
import Logo from '@/components/Logo.js';
import ThemeToggle from '@/components/ThemeToggle.js';

// Split-screen frame for log in, forgot password and change password.
export default function AuthShell({ title, sub, children, stage = 0 }) {
  const stages = ['Plan', 'Invite', 'Host', 'Remember'];
  return (
    <div className="auth">
      <aside className="auth-art">
        <Link href="/" className="brand"><Logo size={34} /></Link>
        <h2>Every event, beautifully run.</h2>
        <p>Guests, itineraries, meals, stalls and the front desk, together in one calm place, from the first invitation to the last goodbye.</p>
        <ol className="stage-line" aria-hidden="true">
          {stages.map((s, i) => <li key={s} className={i <= stage ? 'on' : ''}>{s}</li>)}
        </ol>
      </aside>
      <main className="auth-form">
        <ThemeToggle />
        <div className="auth-card">
          <h1>{title}</h1>
          {sub ? <p className="muted">{sub}</p> : null}
          {children}
        </div>
      </main>
    </div>
  );
}
