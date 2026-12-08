// What each import accepts (the columns, the sample rows) and how a row is turned into data. Not a 'use server' file on purpose:
// the browser can only reach the checked action in app/actions/importing.js.
import { db } from './db.js';
import { audit } from './audit.js';
import { fromInput, isEmail } from './format.js';
import { registerAttendee } from './registration.js';
import { norm } from './csv.js';

const col = (key, label, extra = {}) => ({ key, label, ...extra });
// A "Full name" can also be made from a First name column and a Last name column.
const NAME_PARTS = [['first name', 'given name', 'forename', 'first'], ['last name', 'surname', 'family name', 'second name', 'last']];

export const MAX_FILE_BYTES = 2 * 1024 * 1024;

/* ---------- Small value readers ---------- */

const YES = new Set(['yes', 'y', 'true', '1', 'x', 'needed', 'required']);
export const readYes = (v) => YES.has(norm(v));

// Picks a status from the words people write ("Not attended", "arrived", "Set-up done") or falls back.
function pickStatus(v, table, fallback) {
  const k = norm(v);
  if (!k) return { value: fallback };
  for (const [value, words] of Object.entries(table)) if (words.includes(k)) return { value };
  return { error: `status "${v}" is not one of: ${Object.keys(table).join(', ').replace(/_/g, ' ')}` };
}

// Day first (18/03/2027) as is usual in India. If the first number cannot be a day but the second can, it is read as month first.
// Also accepts 2027-03-18 10:30, 2027-03-18T10:30, 18-Mar-2027 10:30 and 10:30 PM style times. A time is required.
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
export function readDateTime(raw) {
  const s = String(raw ?? '').trim();
  if (!s) return { empty: true };
  let y; let mo; let d;
  let rest;
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T\s,]+(.*))?$/);
  if (m) { y = +m[1]; mo = +m[2]; d = +m[3]; rest = m[4]; }
  if (!m) {
    m = s.match(/^(\d{1,2})[-/.\s]([A-Za-z]{3,9})[-/.\s,]+(\d{2,4})(?:[T\s,]+(.*))?$/);
    if (m) { mo = MONTHS.indexOf(m[2].slice(0, 3).toLowerCase()) + 1; d = +m[1]; y = +m[3]; rest = m[4]; if (mo === 0) m = null; }
  }
  if (!m) {
    m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})(?:[T\s,]+(.*))?$/);
    if (m) { let a = +m[1]; let b = +m[2]; if (a <= 12 && b > 12) [a, b] = [b, a]; d = a; mo = b; y = +m[3]; rest = m[4]; }
  }
  if (!m) return { error: `"${s}" is not a date and time. Use for example 18/03/2027 10:30` };
  if (y < 100) y += 2000;
  const t = String(rest ?? '').trim().match(/^(\d{1,2})(?::(\d{2}))?(?::\d{2})?\s*([ap])?\.?m?\.?$/i);
  if (!t) return { error: `"${s}" needs a time too, for example 18/03/2027 10:30` };
  let hh = +t[1]; const mm = +(t[2] || 0);
  if (t[3]) { if (hh > 12 || hh === 0) return { error: `"${s}" has an impossible time` }; hh = (hh % 12) + (t[3].toLowerCase() === 'p' ? 12 : 0); }
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || hh > 23 || mm > 59) return { error: `"${s}" is not a real date and time` };
  const p = (n) => String(n).padStart(2, '0');
  const iso = fromInput(`${y}-${p(mo)}-${p(d)}T${p(hh)}:${p(mm)}`);
  return iso ? { iso } : { error: `"${s}" is not a real date and time` };
}

const clip = (v, n) => String(v ?? '').trim().slice(0, n);
const limitEmail = (v) => String(v ?? '').trim().toLowerCase();

/* ---------- The imports ---------- */

const REG_STATUS = { confirmed: ['confirmed', 'accepted', 'approved'], pending: ['pending', 'review', 'pendingreview'], waitlisted: ['waitlisted', 'waitlist', 'waiting'] };
const GUEST_STATUS = { invited: ['invited', 'invite'], confirmed: ['confirmed', 'accepted'], attended: ['attended', 'arrived', 'present'], not_attended: ['notattended', 'absent', 'noshow', 'declined'] };
const STALL_STATUS = { available: ['available', 'free', 'open'], booked: ['booked', 'reserved'], confirmed: ['confirmed'], setup_done: ['setupdone', 'setdone', 'done', 'ready'] };
const ITEM_TYPES = ['session', 'flight', 'pickup', 'transfer', 'hotel', 'meal', 'other'];

const PERSON_COLUMNS = (hostOrGuest) => [
  col('full_name', 'Full name', { required: true, aliases: ['name', 'guest name', 'host name', 'person', 'participant name'], parts: NAME_PARTS }),
  col('email', 'Email', { aliases: ['email address', 'e-mail', 'mail', 'email id', 'e-mail address', 'work email'] }),
  col('phone', 'Phone', { aliases: ['mobile', 'mobile number', 'contact number', 'phone number', 'phone no', 'mobile no', 'contact no', 'whatsapp', 'whatsapp number'] }),
  col('company', 'Company', { aliases: ['organisation', 'organization', 'firm', 'company name', 'organisation name', 'organization name'] }),
  col('designation', 'Designation', { aliases: ['job title', 'title', 'role', 'position'] }),
  col('invited_by', 'Invited by', { aliases: ['host', 'referred by', 'invited from'] }),
  col('needs_cab', 'Needs cab', { aliases: ['cab', 'cab needed', 'pickup needed'] }),
  col('status', 'Status', { aliases: ['rsvp'] }),
];

export const IMPORTS = {
  registrations: {
    title: 'registrations', noun: 'registration', perm: 'registration.manage', tab: 'registrations',
    columns: [
      col('full_name', 'Full name', { required: true, aliases: ['name', 'guest name', 'attendee', 'attendee name', 'participant', 'participant name', 'your name'], parts: NAME_PARTS }),
      col('email', 'Email', { required: true, aliases: ['email address', 'e-mail', 'mail', 'email id', 'e-mail address', 'work email', 'official email', 'your email'] }),
      col('phone', 'Phone', { aliases: ['mobile', 'mobile number', 'contact number', 'phone number', 'phone no', 'mobile no', 'contact no', 'whatsapp number', 'cell'] }),
      col('company', 'Company', { aliases: ['organisation', 'organization', 'firm', 'company name', 'organisation name', 'organization name', 'employer'] }),
      col('job_title', 'Job title', { aliases: ['designation', 'title', 'role', 'position', 'job role', 'job'] }),
      col('status', 'Status', { aliases: ['registration status'] }),
    ],
    example: [['Asha Verma', 'asha@example.com', '+91 98765 43210', 'Northwind Travel', 'Events Lead', 'confirmed'], ['Rohan Mehta', 'rohan@example.com', '', 'Globex', 'Marketing Manager', 'pending']],
    help: 'Your file can have any other columns too (such as Timestamp or survey answers): only the columns above are read and the rest are ignored. A First name and a Last name column are joined into the full name. Status can be confirmed, pending or waitlisted (confirmed if left empty). A person who is already registered is skipped. New people get a login that works once they are sent it.',
  },
  guests: {
    title: 'guests', noun: 'guest', perm: 'guest.manage', tab: 'guests', columns: PERSON_COLUMNS('guest'),
    example: [['Meera Nair', 'meera@example.com', '+91 99887 76655', 'Initech', 'Director', 'Aarav Admin', 'yes', 'invited'], ['Dev Kapoor', '', '', 'Hooli', 'VP Sales', '', 'no', 'confirmed']],
    help: 'Only the name is needed. Any other columns in your file are ignored. Status can be invited, confirmed, attended or not attended (invited if left empty). Needs cab is yes or no. Someone already on the list (same email, or same name and company) is skipped.',
  },
  hosts: {
    title: 'hosts', noun: 'host', perm: 'guest.manage', tab: 'hosts', columns: PERSON_COLUMNS('host'),
    example: [['Sana Staff', 'sana@example.com', '+91 98765 00001', 'Eventora', 'Event coordinator', '', 'no', 'confirmed'], ['Kabir Rao', 'kabir@example.com', '', 'Eventora', 'Account manager', '', 'yes', 'invited']],
    help: 'Only the name is needed. Any other columns in your file are ignored. Status can be invited, confirmed, attended or not attended (invited if left empty). Someone already on the list (same email, or same name and company) is skipped.',
  },
  stalls: {
    title: 'stalls', noun: 'stall', perm: 'itinerary.manage', tab: 'stalls',
    columns: [
      col('stall_no', 'Stall number', { aliases: ['stall', 'stall no', 'stall #', 'number', 'booth', 'booth no'] }),
      col('exhibitor', 'Exhibitor', { aliases: ['company', 'exhibitor name', 'brand'] }),
      col('contact_name', 'Contact person', { aliases: ['contact', 'contact name', 'person'] }),
      col('phone', 'Phone', { aliases: ['mobile', 'contact number'] }),
      col('email', 'Email', { aliases: ['email address', 'e-mail'] }),
      col('size', 'Size', { aliases: ['area', 'dimensions'] }),
      col('zone', 'Zone', { aliases: ['hall', 'zone or hall', 'area name', 'location'] }),
      col('status', 'Status', { aliases: ['booking status'] }),
      col('notes', 'Notes', { aliases: ['remarks', 'comments', 'requirements'] }),
    ],
    example: [['A-12', 'Acme Pumps', 'Ritu Sen', '+91 91234 56789', 'ritu@acme.example', '3 x 3 m', 'Hall 2', 'booked', 'Power point needed'], ['A-13', '', '', '', '', '3 x 3 m', 'Hall 2', 'available', 'Corner stall']],
    help: 'Each row needs a stall number or an exhibitor. Any other columns in your file are ignored. Status can be available, booked, confirmed or set-up done (available if left empty). A stall number that already exists is skipped.',
  },
  itinerary: {
    title: 'itinerary items', noun: 'itinerary item', perm: 'itinerary.manage', tab: 'itinerary',
    columns: [
      col('type', 'Type', { aliases: ['kind', 'category'] }),
      col('title', 'Title', { required: true, aliases: ['item', 'name', 'what', 'activity', 'session'] }),
      col('starts', 'Starts', { aliases: ['start', 'starts at', 'start time', 'date and time', 'date time', 'when', 'from'] }),
      col('ends', 'Ends', { aliases: ['end', 'ends at', 'end time', 'to'] }),
      col('location', 'Location', { aliases: ['place', 'venue', 'where'] }),
      col('notes', 'Notes', { aliases: ['details', 'remarks', 'comments'] }),
      col('for', 'For', { aliases: ['guest', 'host', 'person', 'who', 'assigned to', 'for email', 'guest email'] }),
    ],
    example: [['session', 'Opening keynote', '18/03/2027 10:45', '18/03/2027 11:30', 'Main Hall', 'Dr. Leela Menon', ''], ['flight', 'IndiGo 6E 204 to Jaipur', '17/03/2027 11:20', '17/03/2027 13:05', 'Delhi T3', 'Seat 14A', 'meera@example.com']],
    help: 'Any other columns in your file are ignored. Type can be session, flight, pickup, transfer, hotel, meal or other (session if left empty). Dates are day first, like 18/03/2027 10:30, and need a time. For is a guest or host email or name; leave it empty for everyone. An item that is already there (same title, time and person) is skipped.',
  },
};

/* ---------- Running one ----------
   Every runner gets { event, user, records, options } and returns { added, skipped: [{ row, why }], note? }. */

async function runRegistrations({ event, user, records, options }) {
  const skipped = []; let added = 0;
  const seen = new Set();
  for (const r of records) {
    const email = limitEmail(r.email);
    if (!r.full_name) { skipped.push({ row: r.row, why: 'no name' }); continue; }
    if (!isEmail(email)) { skipped.push({ row: r.row, why: email ? `"${r.email}" is not a valid email` : 'no email' }); continue; }
    if (seen.has(email)) { skipped.push({ row: r.row, why: `${email} appears twice in the sheet` }); continue; }
    seen.add(email);
    const st = pickStatus(r.status, REG_STATUS, 'confirmed');
    if (st.error) { skipped.push({ row: r.row, why: st.error }); continue; }
    const res = await registerAttendee({
      event, email, fullName: clip(r.full_name, 200), phone: clip(r.phone, 40), company: clip(r.company, 200), jobTitle: clip(r.job_title, 200),
      status: st.value, actorId: user.id, silent: !options.sendEmails, source: 'import',
    });
    if (res.error) skipped.push({ row: r.row, why: res.error.includes('already registered') ? `${email} is already registered` : res.error });
    else added += 1;
  }
  return { added, skipped, note: options.sendEmails ? '' : 'No emails were sent. Use the Email tab to send each person their login when you are ready.' };
}

async function runPeople({ event, user, records }, side) {
  const skipped = []; let added = 0;
  const have = await db.rows('select email, full_name, company from guests where event_id = $1', [event.id]);
  const emails = new Set(have.map((g) => limitEmail(g.email)).filter(Boolean));
  const names = new Set(have.map((g) => `${norm(g.full_name)}|${norm(g.company)}`));
  await db.tx(async (t) => {
    for (const r of records) {
      const email = limitEmail(r.email);
      if (!r.full_name) { skipped.push({ row: r.row, why: 'no name' }); continue; }
      if (email && !isEmail(email)) { skipped.push({ row: r.row, why: `"${r.email}" is not a valid email` }); continue; }
      const st = pickStatus(r.status, GUEST_STATUS, 'invited');
      if (st.error) { skipped.push({ row: r.row, why: st.error }); continue; }
      const nameKey = `${norm(r.full_name)}|${norm(r.company)}`;
      if (email ? emails.has(email) : names.has(nameKey)) { skipped.push({ row: r.row, why: `${email || r.full_name} is already on the list` }); continue; }
      await t.query(
        `insert into guests (event_id, full_name, company, email, phone, status, designation, invited_by, side, needs_cab)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [event.id, clip(r.full_name, 200), clip(r.company, 200), email, clip(r.phone, 40), st.value, clip(r.designation, 80), clip(r.invited_by, 80), side, readYes(r.needs_cab)]
      );
      if (email) emails.add(email); names.add(nameKey);
      added += 1;
    }
    await audit(t, user.id, `${side}s.imported`, 'event', event.id, { added, skipped: skipped.length });
  });
  return { added, skipped };
}

async function runStalls({ event, user, records }) {
  const skipped = []; let added = 0;
  const have = await db.rows('select stall_no from event_stalls where event_id = $1', [event.id]);
  const nos = new Set(have.map((s) => norm(s.stall_no)).filter(Boolean));
  await db.tx(async (t) => {
    for (const r of records) {
      const no = clip(r.stall_no, 40); const ex = clip(r.exhibitor, 200);
      if (!no && !ex) { skipped.push({ row: r.row, why: 'no stall number or exhibitor' }); continue; }
      const email = limitEmail(r.email);
      if (email && !isEmail(email)) { skipped.push({ row: r.row, why: `"${r.email}" is not a valid email` }); continue; }
      const st = pickStatus(r.status, STALL_STATUS, 'available');
      if (st.error) { skipped.push({ row: r.row, why: st.error }); continue; }
      if (no && nos.has(norm(no))) { skipped.push({ row: r.row, why: `stall ${no} already exists` }); continue; }
      await t.query(
        `insert into event_stalls (event_id, stall_no, exhibitor, contact_name, phone, email, size, zone, status, notes, position)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,(select coalesce(max(position),0)+1 from event_stalls where event_id=$1))`,
        [event.id, no, ex, clip(r.contact_name, 120), clip(r.phone, 40), email, clip(r.size, 60), clip(r.zone, 80), st.value, clip(r.notes, 500)]
      );
      if (no) nos.add(norm(no));
      added += 1;
    }
    await audit(t, user.id, 'stalls.imported', 'event', event.id, { added, skipped: skipped.length });
  });
  return { added, skipped };
}

async function runItinerary({ event, user, records }) {
  const skipped = []; let added = 0;
  const people = await db.rows(
    `select g.id, g.full_name, lower(btrim(g.email)) as email,
            (select u.id from users u where lower(u.email) = lower(btrim(g.email)) limit 1) as user_id
       from guests g where g.event_id = $1`, [event.id]
  );
  const byEmail = new Map(people.filter((p) => p.email).map((p) => [p.email, p]));
  const byName = new Map();
  for (const p of people) { const k = norm(p.full_name); byName.set(k, byName.has(k) ? 'many' : p); }
  const have = await db.rows('select type, title, starts_at, guest_id from itinerary_items where event_id = $1', [event.id]);
  const key = (type, title, iso, gid) => `${type}|${norm(title)}|${iso ? new Date(iso).toISOString() : ''}|${gid || ''}`;
  const keys = new Set(have.map((h) => key(h.type, h.title, h.starts_at, h.guest_id)));
  await db.tx(async (t) => {
    for (const r of records) {
      const title = clip(r.title, 200);
      if (!title) { skipped.push({ row: r.row, why: 'no title' }); continue; }
      const type = norm(r.type) || 'session';
      if (!ITEM_TYPES.includes(type)) { skipped.push({ row: r.row, why: `type "${r.type}" is not one of: ${ITEM_TYPES.join(', ')}` }); continue; }
      const s = readDateTime(r.starts); const e = readDateTime(r.ends);
      if (s.error) { skipped.push({ row: r.row, why: `Starts: ${s.error}` }); continue; }
      if (e.error) { skipped.push({ row: r.row, why: `Ends: ${e.error}` }); continue; }
      if (s.iso && e.iso && new Date(e.iso) < new Date(s.iso)) { skipped.push({ row: r.row, why: 'it ends before it starts' }); continue; }
      let person = null;
      const who = String(r.for ?? '').trim();
      if (who && !['all', 'everyone', 'everybody'].includes(who.toLowerCase())) {
        person = who.includes('@') ? byEmail.get(who.toLowerCase()) : byName.get(norm(who));
        if (person === 'many') { skipped.push({ row: r.row, why: `more than one person is called ${who}; use their email` }); continue; }
        if (!person) { skipped.push({ row: r.row, why: `no guest or host "${who}" on this event` }); continue; }
      }
      const k = key(type, title, s.iso, person?.id);
      if (keys.has(k)) { skipped.push({ row: r.row, why: 'already on the itinerary' }); continue; }
      keys.add(k);
      await t.query(
        `insert into itinerary_items (event_id, user_id, group_id, type, title, starts_at, ends_at, location, notes, guest_id)
         values ($1,$2,null,$3,$4,$5,$6,$7,$8,$9)`,
        [event.id, person?.user_id ?? null, type, title, s.iso ?? null, e.iso ?? null, clip(r.location, 300), clip(r.notes, 1000), person?.id ?? null]
      );
      added += 1;
    }
    await audit(t, user.id, 'itinerary.imported', 'event', event.id, { added, skipped: skipped.length });
  });
  return { added, skipped };
}

export const RUNNERS = {
  registrations: runRegistrations,
  guests: (ctx) => runPeople(ctx, 'guest'),
  hosts: (ctx) => runPeople(ctx, 'host'),
  stalls: runStalls,
  itinerary: runItinerary,
};
