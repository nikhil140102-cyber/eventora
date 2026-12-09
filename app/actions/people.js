'use server';

import { redirect } from 'next/navigation';
import { db } from '@/lib/db.js';
import { guardPlatform, str, url } from '@/lib/guard.js';
import { isEmail } from '@/lib/format.js';
import { audit } from '@/lib/audit.js';

// The do-not-contact list is shared across every client, so only a Super Admin (or Owner) may change it.
// Every export here is callable from the browser, so each one checks its own permission.

// Mark a person as do-not-contact (or allow contact again). Keyed by email, so it covers every event.
export async function setDoNotContact(formData) {
  const actor = await guardPlatform();
  const email = str(formData, 'email').toLowerCase();
  const flag = str(formData, 'do_not_contact') === '1';
  const back = str(formData, 'return_to');
  const target = back.startsWith('/admin/database') ? back : '/admin/database';
  if (!isEmail(email)) redirect(url(target, { error: 'That email address is not valid.' }));
  await db.query(
    `insert into contact_preferences (email, do_not_contact, updated_by, updated_at) values ($1,$2,$3,now())
     on conflict (email) do update set do_not_contact = excluded.do_not_contact, updated_by = excluded.updated_by, updated_at = now()`,
    [email, flag, actor.id]
  );
  await audit(db, actor.id, flag ? 'database.do_not_contact' : 'database.allow_contact', 'contact', email);
  redirect(url(target.split('?')[0], { ...Object.fromEntries(new URLSearchParams(target.split('?')[1] || '')), notice: flag ? 'Marked do not contact. They are left out of the default list and the CSV.' : 'Contact allowed again.' }));
}
