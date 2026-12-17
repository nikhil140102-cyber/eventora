import crypto from 'node:crypto';
import { db } from '@/lib/db.js';
import { isEmail, joinLink, whereText } from '@/lib/format.js';
import { getSetting } from '@/lib/settings.js';
import { registerAttendee } from '@/lib/registration.js';
import { sendAcceptance } from '@/lib/approval.js';
import { recordFailure, tooMany } from '@/lib/ratelimit.js';
import { sendTemplate } from '@/lib/mail.js';
import { fmt } from '@/lib/format.js';

export const dynamic = 'force-dynamic';

const json = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const same = (a, b) => {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

// A landing page (WordPress form handler, HubSpot workflow...) posts a registration here, so the same person
// exists in the app. Authenticated with the event's sync key: Authorization: Bearer <key>.
//   POST /api/events/<slug>/register   { "email": "", "full_name": "", "phone": "", "company": "", "job_title": "" }
export async function POST(request, { params }) {
  const { slug } = await params;
  if ((await getSetting('sync_api_enabled')) !== '1') return json({ ok: false, error: 'Landing-page sync is switched off.' }, 503);
  const auth = request.headers.get('authorization') || '';
  const given = auth.startsWith('Bearer ') ? auth.slice(7).trim() : request.headers.get('x-api-key') || '';
  const ip = (request.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'unknown';
  const limiter = `sync:${slug}:${ip}`;
  if (await tooMany(limiter, 120, 60 * 1000)) return json({ ok: false, error: 'Too many requests.' }, 429);
  const event = await db.one(`select * from events where slug = $1 and deleted_at is null`, [slug]);
  // Same answer for "no such event" and "wrong key", so the endpoint reveals nothing about events.
  if (!event || !event.sync_key || !given || !same(given, event.sync_key)) {
    await recordFailure(limiter);
    return json({ ok: false, error: 'Unauthorised.' }, 401);
  }
  if (event.status === 'archived') return json({ ok: false, error: 'This event is archived.' }, 409);

  let data;
  try {
    data = await request.json();
  } catch {
    return json({ ok: false, error: 'Send a JSON body.' }, 400);
  }
  const email = String(data.email || '').trim().toLowerCase();
  const name = String(data.full_name || data.name || '').trim();
  if (!isEmail(email) || !name) return json({ ok: false, error: 'email and full_name are required.' }, 400);

  const status = event.approval_required ? 'pending' : 'confirmed';
  const r = await registerAttendee({
    event,
    email,
    fullName: name,
    phone: String(data.phone || ''),
    company: String(data.company || ''),
    jobTitle: String(data.job_title || ''),
    status,
    silent: true,
    source: 'landing_sync',
  });
  if (r.error) return json({ ok: true, already: true, message: r.error });
  const user = await db.one('select id, full_name from users where lower(email) = $1', [email]);
  if (status === 'confirmed') await sendAcceptance(event, user.id);
  else {
    await sendTemplate('registration_received', email, {
      name: user.full_name || name,
      event: event.title,
      date: event.starts_at ? fmt(event.starts_at, event.timezone) : 'To be announced',
      venue: whereText(event, 'To be announced'),
      join_link: joinLink(event),
    }, { eventId: event.id });
  }
  return json({ ok: true, status, new_account: r.isNew });
}
