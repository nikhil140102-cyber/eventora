import AuthShell from '@/components/AuthShell.js';
import { Alert } from '@/components/ui.js';
import PasswordField from '@/components/PasswordField.js';
import { changePassword, skipPasswordChange } from '@/app/actions/auth.js';
import { requireUser } from '@/lib/auth.js';

export const dynamic = 'force-dynamic';

export default async function ChangePasswordPage({ searchParams }) {
  const sp = await searchParams;
  const user = await requireUser({ allowPasswordChange: true });
  return (
    <AuthShell title="Choose a new password" stage={1}>
      <form action={changePassword}>
        {user.temp_password ? <p className="muted small">You signed in with a temporary password. Choose your own now, or skip and do it later.</p> : null}
        <Alert error={sp.error} />
        {user.temp_password ? null : (
          <>
            <label htmlFor="current">Current password</label>
            <PasswordField id="current" name="current" autoComplete="current-password" />
          </>
        )}
        <label htmlFor="next">New password (8+ characters)</label>
        <PasswordField id="next" name="next" minLength={8} autoComplete="new-password" />
        <label htmlFor="confirm">Confirm new password</label>
        <PasswordField id="confirm" name="confirm" minLength={8} autoComplete="new-password" />
        <button>Save password</button>
      </form>
      {user.temp_password ? (
        <form action={skipPasswordChange}>
          <button className="secondary skip">Skip for now</button>
        </form>
      ) : null}
    </AuthShell>
  );
}
