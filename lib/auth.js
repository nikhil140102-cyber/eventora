import { cache } from 'react';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { SignJWT, jwtVerify } from 'jose';
import { db } from './db.js';
import { userPermissions } from './permissions.js';
import { guestAccessEnded } from './guestaccess.js';

const COOKIE = 'eventora_session';
const SKIP_COOKIE = 'eventora_pwskip';
const MAX_AGE = 60 * 60 * 24 * 7;

function secret() {
  if (!process.env.AUTH_SECRET) {
    if (process.env.NODE_ENV === 'production') throw new Error('AUTH_SECRET must be set in production.');
    return new TextEncoder().encode('dev-only-secret-change-me-before-production');
  }
  return new TextEncoder().encode(process.env.AUTH_SECRET);
}

const cookieOptions = (maxAge) => ({
  httpOnly: true,
  sameSite: 'lax',
  secure: process.env.NODE_ENV === 'production',
  path: '/',
  maxAge,
  // In production set COOKIE_DOMAIN=.yourdomain.com so one login works on the site and the subdomain.
  ...(process.env.COOKIE_DOMAIN ? { domain: process.env.COOKIE_DOMAIN } : {}),
});

export async function createSession(userId) {
  const token = await new SignJWT({})
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(userId)
    .setIssuedAt()
    .setExpirationTime(`${MAX_AGE}s`)
    .sign(secret());
  const jar = await cookies();
  jar.set(COOKIE, token, cookieOptions(MAX_AGE));
  // A new login starts fresh: the "skip for now" choice does not carry over.
  jar.set(SKIP_COOKIE, '', cookieOptions(0));
}

// "Skip for now" on the temporary-password screen. Lasts until the browser is closed or the person logs out.
export async function skipPasswordChangeFor(userId) {
  const jar = await cookies();
  const { maxAge, ...session } = cookieOptions(0);
  jar.set(SKIP_COOKIE, userId, session);
}

export async function destroySession() {
  const jar = await cookies();
  jar.set(COOKIE, '', cookieOptions(0));
  jar.set(SKIP_COOKIE, '', cookieOptions(0));
}

// The signed-in user, or null. Cached for the duration of one request.
export const getCurrentUser = cache(async () => {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secret());
    const user = await db.one(
      `select id, email, full_name, status, must_change_password from users where id = $1`,
      [payload.sub]
    );
    if (!user || user.status === 'disabled') return null;
    if (await guestAccessEnded(user.id)) return null;
    // temp_password is the real flag. must_change_password is what the rest of the app acts on,
    // and it stays off for this browser session after "Skip for now".
    const skipped = jar.get(SKIP_COOKIE)?.value === user.id;
    return { ...user, temp_password: user.must_change_password, must_change_password: user.must_change_password && !skipped };
  } catch {
    return null;
  }
});

export async function requireUser({ allowPasswordChange = false } = {}) {
  const user = await getCurrentUser();
  if (!user) redirect('/login');
  if (user.must_change_password && !allowPasswordChange) redirect('/change-password');
  return user;
}

// Where a user lands after logging in.
export async function homePathFor(userId) {
  const perms = await userPermissions(userId);
  if (perms.has('event.edit')) return '/admin';
  if (perms.has('dashboard.view')) return '/staff';
  if (perms.has('reception.desk') && !perms.has('portal.view')) return '/reception';
  if (perms.has('vendor.view') && !perms.has('portal.view')) return '/vendor';
  if (perms.has('photo.upload') && !perms.has('portal.view')) return '/photographer';
  if (perms.has('portal.view')) return '/portal';
  if (perms.has('report.view')) return '/client';
  return '/';
}

export function safeNext(next) {
  return next && next.startsWith('/') && !next.startsWith('//') ? next : '';
}
