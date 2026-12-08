'use server';

import { redirect } from 'next/navigation';
import { db } from '@/lib/db.js';
import { requireUser } from '@/lib/auth.js';
import { str, url } from '@/lib/guard.js';
import { audit } from '@/lib/audit.js';

// Every signed-in person can change their own name and contact details. The email address is what they sign in with, so an admin changes that.
export async function saveProfile(formData) {
  const user = await requireUser();
  const name = str(formData, 'full_name').slice(0, 120);
  if (!name) redirect(url('/profile', { error: 'Please enter your name.' }));
  const phone = str(formData, 'phone').slice(0, 40);
  const company = str(formData, 'company').slice(0, 120);
  const job = str(formData, 'job_title').slice(0, 120);
  const before = await db.one('select full_name, phone, company, job_title from users where id = $1', [user.id]);
  await db.query('update users set full_name = $2, phone = $3, company = $4, job_title = $5, updated_at = now() where id = $1', [user.id, name, phone, company, job]);
  const changed = ['full_name', 'phone', 'company', 'job_title'].filter((k) => String(before?.[k] ?? '') !== { full_name: name, phone, company, job_title: job }[k]);
  if (changed.length) await audit(db, user.id, 'profile.updated', 'user', user.id, { changed: changed.map((k) => k.replace('_', ' ')).join(', ') });
  redirect(url('/profile', { notice: changed.length ? 'Your profile is saved.' : 'Nothing was changed.' }));
}
