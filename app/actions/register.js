'use server';

import { redirect } from 'next/navigation';
import { db } from '@/lib/db.js';
import { registerAttendee } from '@/lib/registration.js';
import { str, url } from '@/lib/guard.js';
import { isEmail } from '@/lib/format.js';
import { recordFailure, tooMany } from '@/lib/ratelimit.js';
import { getSetting } from '@/lib/settings.js';
import { loadFields, loadFormSettings, readForm } from '@/lib/formfields.js';

export async function registerForEvent(formData) {
  const slug = str(formData, 'slug');
  const back = `/e/${slug}`;
  const email = str(formData, 'email').toLowerCase();

  const event = await db.one(`select * from events where slug = $1 and status = 'open' and deleted_at is null`, [slug]);
  if (!event) redirect(url(back, { error: 'Registration for this event is closed.' }));
  if ((await getSetting('public_registration_enabled')) !== '1') redirect(url(back, { error: 'Registration is paused for now. Please contact the organiser.' }));
  if (!isEmail(email)) redirect(url(back, { error: 'Please enter a valid email address.' }));

  // Light protection against someone flooding one address with emails.
  const key = `register:${email}`;
  if (await tooMany(key, 5, 60 * 60 * 1000)) redirect(url(back, { error: 'Too many attempts. Please try again later.' }));
  await recordFailure(key);

  // Guests never choose a password here: the account gets a random temporary login that is emailed to them, and the event team can
  // set or reset it from the Registrations table or the guest boards. A password posted by hand is ignored on purpose.

  // The questions this event asks (its manager can change them in the Public page tab). Hidden questions are ignored.
  const form = readForm(await loadFields(event.id), formData);
  if (form.error) redirect(url(back, { error: form.error }));
  // The acceptance box at the end of the form, when the event manager switched it on: it must be ticked, and what was accepted is kept with the registration.
  const settings = await loadFormSettings(event.id);
  if (settings.accept_on) {
    if (!formData.get('accepted')) redirect(url(back, { error: 'Please tick the acceptance box at the end of the form to register.' }));
    form.answers.accepted = { label: settings.accept_text, value: 'Accepted' };
  }
  const r = await registerAttendee({
    event,
    email,
    fullName: form.values.full_name,
    phone: form.values.phone,
    company: form.values.company,
    jobTitle: form.values.job_title,
    answers: form.answers,
    status: event.approval_required ? 'pending' : 'confirmed',
  });
  if (r.error) redirect(url(back, { error: r.error.includes('already') ? `${r.error} Log in to see your details.` : r.error }));
  redirect(url(back, event.approval_required ? { registered: '1', pending: '1' } : { registered: '1' }));
}
