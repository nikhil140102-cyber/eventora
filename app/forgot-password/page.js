import Link from 'next/link';
import AuthShell from '@/components/AuthShell.js';
import { forgotPassword } from '@/app/actions/auth.js';

export const dynamic = 'force-dynamic';

export default async function ForgotPage({ searchParams }) {
  const sp = await searchParams;
  return (
    <AuthShell title="Forgot your password?" sub="Enter the email you registered with and we will send a new temporary password.">
      <form action={forgotPassword}>
        {sp.sent ? (
          <p className="alert ok">If that email is registered, a new temporary password is on its way. It works for 48 hours.</p>
        ) : null}
        <label htmlFor="email">Email</label><input id="email" name="email" type="email" required />
        <button>Send new password</button>
        <p className="alt small"><Link href="/login">Back to log in</Link></p>
      </form>
    </AuthShell>
  );
}
