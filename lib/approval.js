import { db } from './db.js';
import { issueGuestAccess } from './guestaccess.js';
import { appUrl, sendTemplate } from './mail.js';
import { buildInvite } from './ics.js';
import { fmt, joinLink, whereText } from './format.js';

// The "you are in" email: access link, calendar invite and, for someone who has never set or used a
// password (for example from a landing-page sync or an import), a temporary login.
// Kept out of the 'use server' files on purpose.
export async function sendAcceptance(event, userId) {
  const user = await db.one('select id, email, full_name, must_change_password, last_login_at from users where id = $1', [userId]);
  if (!user) return;
  const g = await issueGuestAccess(event, user.id);
  const access = g && g.password
    ? `Your guest login\nLogin ID: ${user.email}\nPassword: ${g.password}\nLog in at: ${appUrl()}/login\nThis login works until ${g.untilText}.`
    : `Open your event page and log in with your email and password:\n${appUrl()}/login\n\nForgot it? ${appUrl()}/forgot-password${g ? `\nYour access works until ${g.untilText}.` : ''}`;
  const invite = buildInvite(event, { url: `${appUrl()}/portal/${event.slug}` });
  await sendTemplate(
    'registration_accepted',
    user.email,
    {
      name: user.full_name || user.email,
      event: event.title,
      date: event.starts_at ? fmt(event.starts_at, event.timezone) : 'To be announced',
      venue: whereText(event, 'To be announced'),
      join_link: joinLink(event),
      access,
    },
    { attachment: invite ? { filename: invite.filename, text: invite.text } : null, eventId: event.id }
  );
}

export async function sendRejection(event, userId) {
  const user = await db.one('select id, email, full_name from users where id = $1', [userId]);
  if (!user) return;
  await sendTemplate('registration_rejected', user.email, { name: user.full_name || user.email, event: event.title }, { eventId: event.id });
}

// "Here is your login": emails the guest the password the team set (or made) for them. Used by the tick box on the Registrations table.
export async function sendGuestLogin(event, userId) {
  const g = await issueGuestAccess(event, userId);
  if (!g || !g.password) return false;
  await sendTemplate('guest_login', g.email, {
    name: g.name || g.email,
    event: event.title,
    email: g.email,
    password: g.password,
    login_url: `${appUrl()}/login`,
    until: g.untilText,
  }, { eventId: event.id });
  return true;
}
