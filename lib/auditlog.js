// Turns audit entries into plain sentences for the Audit log and for a person's own activity on their profile. Nothing here touches the database.
import { PERMISSIONS } from '@/lib/catalog.js';

export const ROLE_NAMES = {
  super_admin: 'Super Admin', owner: 'Owner', admin: 'Admin', event_manager: 'Event manager', photographer: 'Photographer', intern: 'Intern',
  reception: 'Registration desk', vendor: 'Cab / hotel vendor', client: 'Client / partner', attendee: 'Guest',
};
// Most senior first: the badge shown beside a person's name in the log is the first of these they hold.
export const ROLE_RANK = ['super_admin', 'owner', 'admin', 'event_manager', 'reception', 'hotel_reception', 'photographer', 'intern', 'vendor', 'client', 'attendee'];

// The groups the log can be filtered by. A group is a list of action prefixes.
export const AREAS = [
  { key: 'team', label: 'People, roles and access', prefixes: ['user.', 'membership.', 'role.', 'roles.', 'profile.', 'client.'] },
  { key: 'events', label: 'Events and setup', prefixes: ['event.', 'template.', 'groups.', 'plan.', 'budget.', 'quote.', 'vendor.', 'travel.', 'meal.', 'requests.', 'stall', 'itinerary.', 'platform.', 'contact.', 'booking.'] },
  { key: 'registrations', label: 'Registrations and guests', prefixes: ['registration.', 'guest.', 'database.', 'document.', 'guests.', 'hosts.'] },
  { key: 'media', label: 'Photos and videos', prefixes: ['media.'] },
  { key: 'mail', label: 'Emails', prefixes: ['email.', 'email_template.'] },
  { key: 'engage', label: 'Polls and feedback', prefixes: ['poll.', 'feedback.'] },
];
export const areaOf = (action) => AREAS.find((a) => a.prefixes.some((p) => String(action).startsWith(p)))?.key || 'other';
export const areaLabel = (key) => AREAS.find((a) => a.key === key)?.label || 'Other';
// SQL pieces for a filter: the action must start with one of the prefixes.
export const areaPrefixes = (key) => (AREAS.find((a) => a.key === key)?.prefixes || []).map((p) => `${p.replace(/[\\%_]/g, '\\$&')}%`);

const permName = (k) => String((PERMISSIONS.find((p) => p.key === k) || { label: k }).label).split(':')[0];
const list = (a) => (Array.isArray(a) ? a : []).map(permName).join(', ');
// "the Photographer role", or just "a role" for an old entry that did not record which one.
const roleText = (d) => { const n = d.role_name || ROLE_NAMES[d.role] || d.role; return n ? `the ${n} role` : 'a role'; };
const count = (n, one, many = `${one}s`) => `${Number(n) || 0} ${Number(n) === 1 ? one : many}`;
const FIELD_NAME = { group_id: 'who they look after', category: 'category', show_public: 'public page', is_escalation: 'escalation', status: 'status', company: 'company', designation: 'designation', invited_by: 'invited by', needs_cab: 'cab', diet: 'food', side: 'guest or host', provider: 'provider', occupancy: 'occupancy' };
const fieldNames = (a) => (Array.isArray(a) && a.length ? a.map((f) => FIELD_NAME[f] || f).join(', ') : 'nothing');
const quoted = (s) => (s ? ` "${String(s).slice(0, 80)}"` : '');

// n = names found for the entry: n.user (the person it was about), n.event, n.person (a registration's person), n.devent (the event named in the details).
// Each sentence starts with a verb, because the person who did it is shown beside it.
// How the log names each downloaded part of the itinerary (the Schedule is the original, so it is just "the itinerary").
const EXPORT_NAME = { schedule: 'itinerary', cab: 'cab list', flight: 'flight list', hotel: 'stay and hotel list', meals: 'meals list', all: 'full itinerary' };
const REQ_WORD = { cab: 'cab', hotel: 'hotel', flight: 'flight', meals: 'food' };
const TEXT = {
  'membership.added': (d, n) => `Gave ${n.user || 'a person'} ${roleText(d)}${n.devent ? ` for ${n.devent}` : ''}`,
  'membership.removed': (d, n) => `Removed ${roleText(d)} from ${n.user || 'a person'}${n.devent ? ` (${n.devent})` : ''}`,
  'user.invited': (d, n) => (d.new_account === false ? `Gave ${n.user || 'a person'} ${roleText(d)}` : `Created an account for ${n.user || 'a person'} with ${roleText(d)}`),
  'user.updated': (d, n) => `Edited the details of ${n.user || 'a person'}`,
  'user.disabled': (d, n) => `Deactivated ${n.user || 'an account'}`,
  'user.enabled': (d, n) => `Activated ${n.user || 'an account'}`,
  'user.password_set': (d, n) => `Set a new password for ${n.user || 'a person'}`,
  'user.password_changed': () => 'Changed their own password',
  'user.login_resent': (d, n) => (d.by === 'self' ? 'Asked for a new temporary login' : `Sent a new temporary login to ${n.user || 'a person'}`),
  'profile.updated': () => 'Updated their own profile',
  'roles.permissions_saved': (d) => `Changed what ${roleText(d)} can do${d.added?.length ? `. Switched on: ${list(d.added)}` : ''}${d.removed?.length ? `. Switched off: ${list(d.removed)}` : ''}`,
  'client.created': (d) => `Created the client ${d.name || ''}`.trim(),
  'client.updated': (d) => `Edited the client ${d.name || ''}`.trim(),
  'client.archived': (d) => `Archived the client ${d.name || ''}`.trim(),
  'client.restored': (d) => `Restored the client ${d.name || ''}`.trim(),
  'client.deleted': (d) => `Deleted the client ${d.name || ''}`.trim(),
  'client.admin_added': (d, n) => `Made ${n.user || 'a person'} an Admin of ${d.name || 'a client'}`,
  'client.person_added': (d, n) => `Added ${n.user || 'a person'} to ${d.name || 'a client'} ${d.as === 'admin' ? 'as an Admin' : 'as a team member'}`,
  'client.member_removed': (d, n) => `Removed ${n.user || 'a person'} from ${d.name || 'a client'}`,
  'role.created': (d) => `Created ${roleText(d)}`,
  'role.deleted': (d) => `Deleted ${roleText(d)}`,
  'media.uploaded': (d, n) => `Uploaded ${d.kind === 'video' ? 'a video' : 'a photo'}${quoted(d.name)}${n.event ? ` to ${n.event}` : ''}`,
  'media.deleted': (d, n) => `Removed ${d.kind === 'video' ? 'a video' : 'a photo'}${quoted(d.name)}${n.event ? ` from ${n.event}` : ''}`,
  'event.created': (d, n) => `Created the event ${n.event || ''}`.trim(),
  'event.updated': (d, n) => `Edited the event ${n.event || ''}${d.status ? ` (status ${d.status})` : ''}`.trim(),
  'groups.contacts_set': (d) => `Set the contact person of ${d.group || 'a group'} (${count(d.contacts, 'contact')} now looking after it)`,
  'groups.guests_moved': (d) => `Moved ${count(d.guests, 'guest')} to ${d.group || 'a group'}`,
  'requests.created': (d) => `Sent a ${REQ_WORD[d.kind] ? `${REQ_WORD[d.kind]} ` : ''}request to the team${d.source === 'client' ? ' (from the client view)' : ''}`,
  'requests.cancelled': (d) => `Took back a ${REQ_WORD[d.kind] ? `${REQ_WORD[d.kind]} ` : ''}request`,
  'requests.approved': (d) => `Approved ${d.who ? `${d.who}'s` : 'a'} ${REQ_WORD[d.kind] ? `${REQ_WORD[d.kind]} ` : ''}request${d.reply ? ' with a reply' : ''}`,
  'requests.declined': (d) => `Declined ${d.who ? `${d.who}'s` : 'a'} ${REQ_WORD[d.kind] ? `${REQ_WORD[d.kind]} ` : ''}request${d.reply ? ' with a reply' : ''}`,
  'groups.auto_assigned': (d) => `Split ${count(d.guests, 'guest')} across ${count(d.groups, 'group')}`,
  'contact.bulk_updated': (d) => `Changed ${count(d.count, 'contact')} together (${fieldNames(d.fields)})`,
  'guest.bulk_updated': (d) => `Changed ${count(d.count, 'guest or host', 'guests and hosts')} together (${fieldNames(d.fields)})`,
  'booking.bulk_updated': (d) => `Changed ${count(d.count, 'itinerary entry', 'itinerary entries')} together (${fieldNames(d.fields)})`,
  'event.purged': (d) => `Removed the event${d.slug ? ` ${d.slug}` : ''} for good${d.reason ? ` (${d.reason})` : ''}`,
  'event.deleted': (d) => `Deleted the event${d.slug ? ` ${d.slug}` : ''}`,
  'event.client_changed': (d, n) => `Moved the event ${n.event || d.title || ''} to the client ${d.to || ''}`.replace(/\s+/g, ' ').trim(),
  'event.duplicated': (d, n) => `Copied ${d.from || 'an event'} to ${n.event || 'a new event'}`,
  'event.setup_saved': (d, n) => `Saved the setup of ${n.event || 'an event'}${d.on?.length ? `. Switched on: ${d.on.join(', ')}` : ''}${d.off?.length ? `. Switched off: ${d.off.join(', ')}` : ''}`,
  'registration.created': (d, n) => `Registered ${d.email || n.person || 'someone'}${n.event ? ` for ${n.event}` : ''}`,
  'registration.updated': (d, n) => `Edited the registration of ${n.person || 'a guest'}`,
  'registration.removed': (d, n) => `Removed the registration of ${n.person || 'a guest'}`,
  'registration.accepted': (d, n) => `Accepted the registration of ${n.person || 'a guest'}`,
  'registration.rejected': (d, n) => `Rejected the registration of ${n.person || 'a guest'}`,
  'registration.accepted_all': (d, n) => `Accepted every pending registration${n.event ? ` for ${n.event}` : ''}`,
  'registration.checked_in': (d, n) => `Checked in ${n.person || 'a guest'}`,
  'registration.check_in_undone': (d, n) => `Undid the check-in of ${n.person || 'a guest'}`,
  'registration.exported': (d, n) => `Downloaded the registrations${n.event ? ` of ${n.event}` : ''}`,
  'itinerary.exported': (d, n) => `Downloaded the ${EXPORT_NAME[d.section] || 'itinerary'}${n.event ? ` of ${n.event}` : ''} as ${d.format === 'xlsx' ? 'an Excel file' : 'a CSV file'}${d.rows != null ? ` (${d.rows} ${Number(d.rows) === 1 ? 'item' : 'items'})` : ''}`,
  'registration.password_set': (d, n) => `Set a password for ${n.person || 'a guest'}`,
  'guest.login_reissued': (d, n) => `Sent a new login to ${n.person || 'a guest'}`,
  'guest.password_set': (d, n) => `Set a password for ${n.person || 'a guest'}`,
  'guest.arrived': (d) => (d.via === 'qr' ? 'Marked a guest as arrived by scanning their pass' : 'Marked a guest as arrived'),
  'guest.arrival_undone': () => 'Undid a guest arrival',
  'guest.id_matched': (d, n) => `Matched the face of ${n.person || n.user || 'a guest'} with their ID picture and checked them in`,
  'guest.id_mismatch': (d, n) => `Reported that the face of ${n.person || n.user || 'a guest'} does not match their ID picture (not checked in)`,
  'guest.id_checked': (d, n) => `Checked in ${n.person || n.user || 'a guest'} without an ID picture${d.reason ? ` (${d.reason})` : ''}`,
  'document.viewed': (d) => (d.via === 'desk' ? 'Showed the registration desk a guest ID card, blurred, with only the photo and the name clear' : d.via === 'hotel' ? 'Hotel reception opened a guest ID document as uploaded' : 'Opened a guest ID document'),
  'document.desk_marked': (d) => `${d.source === 'auto' ? 'Searched for the face on' : 'Marked the face' + (d.name ? ' and name' : '') + ' on'} a guest ID for the registration desk`,
  'document.uploaded': (d) => `Uploaded an ID document${d.by === 'team' ? ' for a guest' : ''}`,
  'document.deleted': (d) => `Deleted an ID document${d.by === 'guest' ? ' (by the guest)' : ''}`,
  'document.verified': () => 'Verified an ID document',
  'document.rejected': () => 'Rejected an ID document',
  'email.bulk_sent': (d, n) => `Sent an email to ${d.group || 'a group'}${d.sent != null ? ` (${d.sent} sent)` : ''}${n.event ? ` for ${n.event}` : ''}`,
  'email.scheduled': (d, n) => `Scheduled an email to ${d.group || 'a group'} for ${d.send_on || 'a later day'}${n.event ? ` for ${n.event}` : ''}`,
  'email.schedule_cancelled': (d, n) => `Cancelled a scheduled email${d.send_on ? ` (${d.send_on})` : ''}${n.event ? ` for ${n.event}` : ''}`,
  'email.job_ran': (d, n) => `Sent a scheduled email to ${d.group || 'a group'}${d.queued != null ? ` (${d.queued} emails)` : ''}${n.event ? ` for ${n.event}` : ''}`,
  'email.queue_sent': (d, n) => `Sent the waiting emails${d.sent != null ? ` (${d.sent} sent)` : ''}${n.event ? ` for ${n.event}` : ''}`,
  'email.retried': (d, n) => `Tried failed emails again${d.retried != null ? ` (${d.retried})` : ''}${n.event ? ` for ${n.event}` : ''}`,
  'email_template.updated': () => 'Edited an email template',
  'email.test_sent': () => 'Sent a test email',
  'poll.created': () => 'Created a poll', 'poll.deleted': () => 'Deleted a poll', 'poll.open': () => 'Opened a poll', 'poll.closed': () => 'Closed a poll', 'poll.draft': () => 'Moved a poll back to draft',
  'feedback.submitted': () => 'Sent feedback',
  'platform.settings_saved': () => 'Saved the platform settings',
  'platform.mail_saved': (d) => (d.service ? `Changed the email settings (now sending through ${d.service})` : d.cleared ? 'Cleared the email settings (the server\'s settings are used again)' : 'Changed the email settings'),
};

export function describe(row) {
  const d = row.detail && typeof row.detail === 'object' ? row.detail : {};
  const n = { user: row.target_user, event: row.target_event, person: row.target_person, devent: row.detail_event };
  const f = TEXT[row.action];
  if (f) return f(d, n);
  const words = String(row.action).replace(/[._]/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

// The part of an entry worth opening to read: every detail that is not already in the sentence, as plain label and value pairs.
const HIDE = new Set(['role', 'role_name', 'added', 'removed', 'on', 'off', 'event_id']);
export function detailRows(row) {
  const d = row.detail && typeof row.detail === 'object' ? row.detail : {};
  return Object.entries(d).filter(([k, v]) => !HIDE.has(k) && v !== null && v !== '' && typeof v !== 'object')
    .map(([k, v]) => [k.replace(/_/g, ' '), typeof v === 'boolean' ? (v ? 'yes' : 'no') : String(v)]);
}
