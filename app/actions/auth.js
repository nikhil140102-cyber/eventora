'use server';

import { redirect } from 'next/navigation';
import { db } from '@/lib/db.js';
import { createSession, destroySession, homePathFor, requireUser, safeNext, skipPasswordChangeFor } from '@/lib/auth.js';
import { hashPassword, verifyPassword } from '@/lib/passwords.js';
import { issueTemporaryLogin } from '@/lib/credentials.js';
import { guestAccessEnded } from '@/lib/guestaccess.js';
import { clearFailures, recordFailure, tooMany } from '@/lib/ratelimit.js';
import { audit } from '@/lib/audit.js';
import { str, url } from '@/lib/guard.js';

export async function login(formData) {
  const email = str(formData, 'email').toLowerCase();
  const password = String(formData.get('password') ?? '');
  const next = safeNext(str(formData, 'next'));
  const key = `login:${email}`;

  if (await tooMany(key)) {
    redirect(url('/login', { error: 'Too many attempts. Please try again in 15 minutes.', next }));
  }

  const user = await db.one('select * from users where lower(email) = $1', [email]);
  const ok = user && user.status !== 'disabled' && (await verifyPassword(password, user.password_hash));
  if (!ok) {
    await recordFailure(key);
    redirect(url('/login', { error: 'Email or password is incorrect.', next }));
  }

  if (
    user.must_change_password &&
    user.temp_credential_expires_at &&
    new Date(user.temp_credential_expires_at) < new Date()
  ) {
    redirect(url('/login', { error: 'Your temporary password has expired. Use "Resend my login" below.', next }));
  }

  if (await guestAccessEnded(user.id)) {
    await recordFailure(key);
    redirect(url('/login', { error: 'Your guest access has ended. Please ask the event team if you still need it.', next }));
  }
  await clearFailures(key);
  await db.query('update users set last_login_at = now() where id = $1', [user.id]);
  await createSession(user.id);
  if (user.must_change_password) redirect('/change-password');
  redirect(next || (await homePathFor(user.id)));
}

export async function logout() {
  await destroySession();
  redirect('/');
}

export async function changePassword(formData) {
  const user = await requireUser({ allowPasswordChange: true });
  const current = String(formData.get('current') ?? '');
  const next = String(formData.get('next') ?? '');
  const confirm = String(formData.get('confirm') ?? '');

  const row = await db.one('select password_hash, must_change_password from users where id = $1', [user.id]);
  // Someone who has just signed in with a temporary password does not have to type it again.
  if (!row.must_change_password && !(await verifyPassword(current, row.password_hash))) {
    redirect(url('/change-password', { error: 'The current password is not correct.' }));
  }
  if (next.length < 8) redirect(url('/change-password', { error: 'The new password must be at least 8 characters.' }));
  if (next !== confirm) redirect(url('/change-password', { error: 'The new passwords do not match.' }));
  if (await verifyPassword(next, row.password_hash)) redirect(url('/change-password', { error: 'Choose a password different from the current one.' }));

  await db.query(
    `update users set password_hash = $2, must_change_password = false, temp_credential_expires_at = null, board_password_enc = null, updated_at = now() where id = $1`,
    [user.id, await hashPassword(next)]
  );
  await audit(db, user.id, 'user.password_changed', 'user', user.id);
  redirect(await homePathFor(user.id));
}

// Lets someone who signed in with a temporary password carry on without choosing a new one yet.
// The next login asks again.
export async function skipPasswordChange() {
  const user = await requireUser({ allowPasswordChange: true });
  await skipPasswordChangeFor(user.id);
  redirect(await homePathFor(user.id));
}

// "Resend my login": gives the person a new temporary password. Always shows the same message,
// so the form cannot be used to find out who has an account.
export async function forgotPassword(formData) {
  const email = str(formData, 'email').toLowerCase();
  const key = `forgot:${email}`;
  if (!(await tooMany(key, 3, 60 * 60 * 1000))) {
    await recordFailure(key);
    const user = await db.one(`select id, full_name, email from users where lower(email) = $1 and status <> 'disabled'`, [email]);
    if (user) {
      await issueTemporaryLogin(user, 'login_reset');
      await audit(db, user.id, 'user.login_resent', 'user', user.id, { by: 'self' });
    }
  }
  redirect(url('/forgot-password', { sent: '1' }));
}
