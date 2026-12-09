import Link from 'next/link';
import AuthShell from '@/components/AuthShell.js';
import { Alert } from '@/components/ui.js';
import PasswordField from '@/components/PasswordField.js';
import { login } from '@/app/actions/auth.js';
import { getCurrentUser, homePathFor, safeNext } from '@/lib/auth.js';
import { redirect } from 'next/navigation';

export const dynamic = 'force-dynamic';

const DEMO = [['Super Admin', 'superadmin'], ['Admin', 'admin'], ['Registration desk', 'reception'], ['Hotel reception', 'hotelreception'], ['Photographer', 'photographer'], ['Intern', 'intern'], ['Guest', 'attendee']];

export default async function LoginPage({ searchParams }) {
  const sp = await searchParams;
  const user = await getCurrentUser();
  if (user && !user.must_change_password) redirect(await homePathFor(user.id));
  return (
    <AuthShell title="Welcome back" sub="Log in to manage your events.">
      <form action={login}>
        <Alert error={sp.error} notice={sp.notice} />
        <input type="hidden" name="next" value={safeNext(sp.next)} />
        <label htmlFor="email">Email</label><input id="email" name="email" type="email" required autoComplete="username" autoFocus />
        <label htmlFor="password">Password</label><PasswordField id="password" name="password" autoComplete="current-password" />
        <button>Log in</button>
        <p className="alt small"><Link href="/forgot-password">Forgot your password?</Link></p>
      </form>
      {process.env.NODE_ENV !== 'production' ? (
        <details className="demo">
          <summary>Demo logins (localhost only)</summary>
          <table><tbody>
            {DEMO.map(([role, id]) => <tr key={id}><td>{role}</td><td><code>{id}@eventora.test</code></td></tr>)}
          </tbody></table>
          <p className="muted small" style={{ margin: '6px 0 0' }}>Password for all: <code>Eventora@123</code></p>
        </details>
      ) : null}
    </AuthShell>
  );
}
