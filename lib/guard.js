import { redirect } from 'next/navigation';
import { requireUser } from './auth.js';
import { can, isPlatformUser } from './permissions.js';

// For server actions and pages: signed in, and holds the permission (for the event, if given).
export async function guard(permission, eventId = null) {
  const user = await requireUser();
  if (!(await can(user.id, permission, eventId))) redirect('/forbidden');
  return user;
}

// Build a path with query parameters, skipping empty ones.
export function url(path, params = {}) {
  const q = new URLSearchParams(
    Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '')
  ).toString();
  if (!q) return path;
  return `${path}${path.includes('?') ? '&' : '?'}${q}`;
}

// Trimmed string from a form.
export const str = (formData, key) => String(formData.get(key) ?? '').trim();

// For the Clients screens and actions: only a Super Admin (or the older Owner role) may open them.
export async function guardPlatform() {
  const user = await requireUser();
  if (!(await isPlatformUser(user.id))) redirect('/forbidden');
  return user;
}
