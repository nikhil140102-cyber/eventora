// Baseline data (roles, permissions, email templates) and demo data for localhost.

import { syncGuestsForEvent } from './guestsync.js';
import { writeFeatures, presetFor } from './features.js';
import { hashPassword, randomPassword, TEMP_PASSWORD_HOURS } from './passwords.js';
import { PERMISSIONS, SUPER_ONLY, LOCKED_ROLES } from './catalog.js';
import { seedStandardPlan } from './plan.js';
import { cleanSettings } from './templates.js';
import { EXCEL_TEMPLATE, EXCEL_TEMPLATE_NAME } from './builtin-templates.js';

// On a live demo site set DEMO_PASSWORD so the demo accounts do not use the password that is printed in the README.
export const DEMO_PASSWORD = process.env.DEMO_PASSWORD || 'Eventora@123';

// Every action in the app is one of these permissions. Roles are bundles of them (see roles and role_permissions).
export const ALL_PERMISSIONS = PERMISSIONS.map((p) => p.key);

// There is no Staff category any more: anyone who still has it becomes a Registration desk user for the same event, then the role is removed.
// Safe to run again and again (it does nothing once Staff is gone).
export async function retireStaffRole(db) {
  const staff = await db.one(`select id from roles where key = 'staff'`);
  const desk = await db.one(`select id from roles where key = 'reception'`);
  if (!staff || !desk) return;
  const none = '00000000-0000-0000-0000-000000000000';
  await db.query(
    `delete from memberships m where m.role_id = $1 and exists (
       select 1 from memberships x where x.user_id = m.user_id and x.role_id = $2 and x.org_id = m.org_id
          and coalesce(x.event_id, '${none}'::uuid) = coalesce(m.event_id, '${none}'::uuid))`,
    [staff.id, desk.id]
  );
  await db.query('update memberships set role_id = $2 where role_id = $1', [staff.id, desk.id]);
  await db.query('delete from roles where id = $1', [staff.id]);
}

// The Photographer role covers the whole organisation now (the events they see are the ones with the Pictures and videos module on).
// A photographer who was tied to single events becomes a whole-organisation photographer. Safe to run again.
export async function widenPhotographers(db) {
  const role = await db.one(`select id from roles where key = 'photographer'`);
  if (!role) return;
  await db.query(
    `delete from memberships m where m.role_id = $1 and m.event_id is not null and (
       exists (select 1 from memberships x where x.role_id = m.role_id and x.user_id = m.user_id and x.org_id = m.org_id and x.event_id is null)
       or exists (select 1 from memberships y where y.role_id = m.role_id and y.user_id = m.user_id and y.org_id = m.org_id and y.event_id is not null and y.id < m.id))`,
    [role.id]
  );
  await db.query('update memberships set event_id = null where role_id = $1 and event_id is not null', [role.id]);
}

// What no staff role holds: the guest and vendor screens, and the platform settings (Super Admin only).
const ORG_ONLY = ['portal.view', 'poll.vote', 'feedback.submit', 'request.create', 'vendor.view', ...SUPER_ONLY];
// What an Event manager does not get: people, roles and the audit log, the full database export and email template editing.
// Roles and the wording of emails are shared by every client, so only a Super Admin changes them. An Admin works inside one client.
const PLATFORM_CONFIG = ['role.manage', 'email.template'];
const NOT_FOR_EVENT_MANAGER = ['user.manage', 'role.manage', 'audit.view', 'database.view', 'database.export', 'email.template'];

const ROLES = [
  {
    key: 'super_admin',
    name: 'Super Admin',
    scope: 'organisation',
    description: 'Runs the platform and sees every client. Creates clients and assigns their admins, changes roles and email wording, and sets platform settings and data retention. Only a Super Admin can create or change another Super Admin.',
    permissions: ALL_PERMISSIONS,
  },
  {
    key: 'admin',
    name: 'Admin',
    scope: 'organisation',
    description: 'Runs one client\'s events. Plans and runs the events, manages guests and the client\'s team, reads the audit log, and sends emails. Sees only the client it was assigned to. Cannot change roles, email wording or platform settings.',
    permissions: ALL_PERMISSIONS.filter((p) => !ORG_ONLY.includes(p) && !PLATFORM_CONFIG.includes(p)),
  },
  {
    key: 'event_manager',
    name: 'Event manager',
    scope: 'organisation',
    description: 'Runs events day to day: plan, setup, guests, travel, cabs, budget and emails. Cannot manage users, roles, the people database or email templates.',
    permissions: ALL_PERMISSIONS.filter((p) => !ORG_ONLY.includes(p) && !NOT_FOR_EVENT_MANAGER.includes(p)),
  },
  {
    key: 'photographer',
    name: 'Photographer',
    scope: 'organisation',
    description: 'Takes the photos at the events and uploads them. Sees every event that has the Pictures and videos module switched on, and can upload photos and videos to any of them.',
    permissions: ['photo.upload'],
  },
  {
    key: 'intern',
    name: 'Intern',
    scope: 'event',
    description: 'Helps on the event day for the events they are assigned to: sees the event-day dashboard, registrations and guest list, and checks people in (at the desk the ID opens blurred after a QR scan, with only the photo and name clear, so the face can be matched). Cannot edit events, change settings or manage people.',
    permissions: ['dashboard.view', 'registration.view', 'registration.checkin', 'guest.view', 'reception.desk', 'reception.id_check'],
  },
  {
    key: 'vendor',
    name: 'Cab / hotel vendor',
    scope: 'event',
    description: 'A cab or hotel vendor for the events they are assigned to. Sees the cab list and hotel stays (names, phone numbers and addresses only) and sends their own cab quote.',
    permissions: ['vendor.view'],
  },
  {
    key: 'reception',
    name: 'Registration desk',
    scope: 'event',
    description: 'Works the welcome desk on the event day: sees every guest and host of the events they are assigned to and marks who has arrived, and can edit the list during check-in. After a QR scan, sees the guest\'s ID blurred beyond reading with only the photo and name clear, so the face can be matched before check-in; the rest of the document stays hidden. Otherwise sees names, companies and designations only.',
    permissions: ['reception.desk', 'reception.edit', 'reception.id_check'],
  },
  {
    key: 'hotel_reception',
    name: 'Hotel reception',
    scope: 'event',
    description: 'The hotel\'s check-in desk. Opens the guests\' ID documents exactly as they were uploaded (nothing hidden), and marks the face and name the Registration desk is shown. Also scans passes and marks arrivals. Can be given for one event, for several events, or for a whole client (every event of that client).',
    permissions: ['reception.desk', 'reception.id_check', 'document.original'],
  },
  {
    key: 'client',
    name: 'Client / partner',
    scope: 'event',
    description: 'The customer an event is for. Limited view of their own events: the guest list and the feedback summary.',
    permissions: ['report.view', 'request.create'],
  },
  {
    key: 'attendee',
    name: 'Guest',
    scope: 'event',
    description: 'A guest of the event. Sees their own registration, itinerary, meals and QR pass, votes in polls and gives feedback.',
    permissions: ['portal.view', 'poll.vote', 'feedback.submit', 'request.create'],
  },
];

const TEMPLATES = [
  {
    key: 'registration_confirmation',
    description: 'Sent when a new person registers. Includes their temporary login.',
    subject: "You're registered for {{event}}",
    body: `Hi {{name}},

Thank you for registering for {{event}}.

Registration status: {{status}}
When: {{date}}
Where: {{venue}}

Log in to see the event details, the guest list and your support contacts:
{{login_url}}

Your login
Email: {{email}}
Temporary password: {{password}}

You will be asked to choose a new password the first time you log in. The temporary password stops working after {{expires}}.

Eventora`,
  },
  {
    key: 'bulk_invitation',
    description: 'Sample for the Email tab: invite people to register.',
    subject: "You're invited: {{event}}",
    body: `Hi {{name}},

We would love to see you at {{event}}.

When: {{date}}
Where: {{venue}}

Register here (it takes a minute):
{{register_url}}

Eventora`,
  },
  {
    key: 'bulk_login_credentials',
    description: 'Sample for the Email tab: sends each person their own login. Every person gets a different password.',
    subject: 'Your login for {{event}}',
    body: `Hi {{name}},

Your Eventora login for {{event}} is ready.

Log in here: {{login_url}}
Email: {{email}}
Password: {{password}}

Please choose your own password the first time you log in. This one stops working after {{expires}}.

Eventora`,
  },
  {
    key: 'bulk_reminder',
    description: 'Sample for the Email tab: a reminder a few days before the event.',
    subject: 'Reminder: {{event}} is on {{date}}',
    body: `Hi {{name}},

A quick reminder that {{event}} is coming up.

When: {{date}}
Where: {{venue}}

Log in to see the agenda, your support contacts and the guest list:
{{login_url}}

See you there,
Eventora`,
  },
  {
    key: 'bulk_event_day',
    description: 'Sample for the Email tab: sent on the morning of the event.',
    subject: 'Today: {{event}}',
    body: `Hi {{name}},

Today is the day. {{event}} starts at {{date}} at {{venue}}.

Please arrive a little early for check-in and keep this email handy. If you need help on the day, your support contacts are in the portal:
{{login_url}}

Eventora`,
  },
  {
    key: 'bulk_itinerary',
    description: 'Sample for the Email tab: send each person their own plan (sessions, cab, flight, hotel, meals). People with nothing planned are skipped.',
    subject: 'Your itinerary for {{event}}',
    body: `Hi {{name}},

Here is your plan for {{event}}, as it stands today.

{{itinerary}}

Everything is also on your event page, with any changes, and your support contacts:
{{login_url}}

Eventora`,
  },
  {
    key: 'bulk_tomorrow',
    description: 'Sample for the Email tab: a reminder the day before, with that guest\'s plan for tomorrow. Schedule it "1 day before the event". People with nothing planned tomorrow are skipped.',
    subject: 'Tomorrow at {{event}}: your plan',
    body: `Hi {{name}},

A quick reminder for tomorrow at {{event}}.

Your plan for tomorrow
{{itinerary_tomorrow}}

Where: {{venue}}

If anything changes you will see it on your event page:
{{login_url}}

See you there,
Eventora`,
  },
  {
    key: 'bulk_thank_you',
    description: 'Sample for the Email tab: thank people after the event and ask for feedback.',
    subject: 'Thank you for joining {{event}}',
    body: `Hi {{name}},

Thank you for being part of {{event}}. We hope you enjoyed it.

We would love to hear what you thought. It takes two minutes:
{{login_url}}

If you enjoyed it, a Google review helps us a lot: {{review_url}}

Eventora`,
  },
  {
    key: 'registration_confirmed',
    description: 'Sent when someone registers and sets their own password (or an admin sets it for them). No password is emailed.',
    subject: "You're registered for {{event}}",
    body: `Hi {{name}},

Thank you for registering for {{event}}.

Registration status: {{status}}
When: {{date}}
Where: {{venue}}

Log in with your email ({{email}}) and your password:
{{login_url}}

Forgot it? Request a new one here: {{forgot_url}}

Eventora`,
  },
  {
    key: 'user_invite_set',
    description: 'Sent when an admin adds a team member and sets their password. No password is emailed.',
    subject: 'You have been added to Eventora',
    body: `Hi {{name}},

You have been added to Eventora as: {{role}}.

Log in here: {{login_url}}
Email: {{email}}

Your password has been set by the organiser. Ask them for it, then change it from the login page if you wish.

Eventora`,
  },
  {
    key: 'registration_received',
    description: 'Sent when a registration needs approval first (event set to "approve registrations").',
    subject: 'We received your registration for {{event}}',
    body: `Hi {{name}},

Thank you for registering for {{event}}. We have your details and will confirm your place shortly.

When: {{date}}
Where: {{venue}}

You will get another email with your access link once your registration is accepted.

Eventora`,
  },
  {
    key: 'registration_accepted',
    description: 'Sent when a registration is accepted. Carries the access link and a calendar invite (.ics file).',
    subject: 'You are in: {{event}}',
    body: `Hi {{name}},

Good news: your registration for {{event}} is accepted.

When: {{date}}
Where: {{venue}}

A calendar invite is attached, so you can block the time.

{{access}}

Once you are in you will see your itinerary and everything else for the event in one place.

Eventora`,
  },
  {
    key: 'registration_rejected',
    description: 'Sent when a registration is not accepted.',
    subject: 'About your registration for {{event}}',
    body: `Hi {{name}},

Thank you for your interest in {{event}}. Unfortunately we are not able to offer you a place this time.

If you think this is a mistake, please reply to this email or contact the organiser.

Eventora`,
  },
  {
    key: 'bulk_documents_reminder',
    description: 'Sample for the Email tab: ask guests who have not uploaded an ID document to do so (pick "People with no document yet").',
    subject: 'Please upload your ID for {{event}}',
    body: `Hi {{name}},

So that the hotel can check you in quickly, please upload a scan or photo of your ID in your event page:
{{login_url}}

It only takes a minute, and you will see a Documents section on your event page. If you would rather not upload it, call the support number shown on the same page and we will help.

Eventora`,
  },
  {
    key: 'bulk_itinerary_update',
    description: 'Sample for the Email tab: tell guests the itinerary or travel details have changed.',
    subject: 'Update for {{event}}: please check your itinerary',
    body: `Hi {{name}},

We have updated the itinerary and travel details for {{event}}. Please open your event page to see the latest:
{{login_url}}

Eventora`,
  },
  {
    key: 'registration_existing',
    description: 'Sent when someone who already has an account registers for another event.',
    subject: "You're registered for {{event}}",
    body: `Hi {{name}},

Thank you for registering for {{event}}.

Registration status: {{status}}
When: {{date}}
Where: {{venue}}

You already have an Eventora account, so log in with your existing password:
{{login_url}}

Forgot it? Request a new one here: {{forgot_url}}

Eventora`,
  },
  {
    key: 'guest_login',
    description: 'Sent when the event team sets a guest password and chooses to email it. Includes the login ID and the password.',
    subject: 'Your login for {{event}}',
    body: `Hi {{name}},

Here is your login for {{event}}.

Login ID: {{email}}
Password: {{password}}
Log in at: {{login_url}}

This login works until {{until}}.

Eventora`,
  },
  {
    key: 'login_reset',
    description: 'Sent when a login is resent (attendee request or admin button).',
    subject: 'Your new Eventora login',
    body: `Hi {{name}},

Here is a new temporary login for Eventora.

Email: {{email}}
Temporary password: {{password}}

Log in here: {{login_url}}
You will be asked to choose a new password. This one stops working after {{expires}}.

Eventora`,
  },
  {
    key: 'user_invite',
    description: 'Sent when an admin invites a team member.',
    subject: 'You have been invited to Eventora',
    body: `Hi {{name}},

You have been added to Eventora as: {{role}}.

Log in here: {{login_url}}
Email: {{email}}
Temporary password: {{password}}

You will be asked to choose a new password. This one stops working after {{expires}}.

Eventora`,
  },
];

export async function ensureBaseline(db) {
  await db.query(`insert into organizations (name, slug) values ('Eventora','eventora') on conflict (slug) do nothing`);
  // The Default client holds everything that existed before clients were added, and any event made without choosing a client.
  await db.query(
    `insert into clients (org_id, name, slug, is_default) select id, 'Default client', 'default', true from organizations order by created_at limit 1 on conflict do nothing`
  );

  // Roles, permissions and email templates only change when the code changes, so a start with the same definitions
  // as last time skips this block (it used to cost over a hundred round trips to the database on every cold start).
  const { createHash } = await import('node:crypto');
  const version = createHash('sha256').update(JSON.stringify({ ROLES, TEMPLATES, LOCKED_ROLES })).digest('hex');
  const stored = await db.one(`select value from platform_settings where key = 'baseline_version'`);
  if (stored?.value !== version) {
    for (const r of ROLES) {
      const before = await db.one('select id from roles where key = $1', [r.key]);
      const row = await db.one(
        `insert into roles (key, name, scope, description) values ($1,$2,$3,$4)
         on conflict (key) do update set name = excluded.name, scope = excluded.scope, description = excluded.description
         returning id`,
        [r.key, r.name, r.scope, r.description]
      );
      // Super Admin is locked and always have everything they are meant to. Other roles get their
      // starting permissions once, so changes made on the Roles & access screen are not undone on restart.
      if (before && !LOCKED_ROLES.includes(r.key)) continue;
      await db.query(
        `insert into role_permissions (role_id, permission) select $1, unnest($2::text[]) on conflict do nothing`,
        [row.id, r.permissions]
      );
    }
    await retireStaffRole(db);
    await widenPhotographers(db);
    for (const t of TEMPLATES) {
      await db.query(
        `insert into email_templates (key, description, subject, body) values ($1,$2,$3,$4) on conflict (key) do nothing`,
        [t.key, t.description, t.subject, t.body]
      );
    }
    await db.query(
      `insert into platform_settings (key, value) values ('baseline_version', $1) on conflict (key) do update set value = excluded.value, updated_at = now()`,
      [version]
    );
  }

  // First Super Admin: INITIAL_SUPER_ADMIN_EMAIL. Creates the account (or adds the role to an existing account)
  // when no Super Admin exists yet.
  const superEmail = (process.env.INITIAL_SUPER_ADMIN_EMAIL || '').trim().toLowerCase();
  if (superEmail) {
    const has = await db.one(`select 1 as x from memberships m join roles r on r.id = m.role_id where r.key = 'super_admin' limit 1`);
    if (!has) {
      const org = await db.one('select id from organizations limit 1');
      const role = await db.one(`select id from roles where key = 'super_admin'`);
      let user = await db.one('select id from users where lower(email) = $1', [superEmail]);
      if (!user) {
        const temp = randomPassword();
        user = await db.one(
          `insert into users (email, password_hash, full_name, status, source, must_change_password, temp_credential_expires_at)
           values ($1,$2,'Super Admin','active','admin_created',true, now() + make_interval(hours => $3::int)) returning id`,
          [superEmail, await hashPassword(temp), String(TEMP_PASSWORD_HOURS)]
        );
        console.log(`\n[eventora] First Super Admin created. Email: ${superEmail}  Temporary password: ${temp}\n`);
      } else console.log(`\n[eventora] ${superEmail} is now a Super Admin.\n`);
      await db.query(`insert into memberships (user_id, role_id, org_id) values ($1,$2,$3) on conflict do nothing`, [user.id, role.id, org.id]);
    }
  }

  // Locked out? Set SUPER_ADMIN_NEW_PASSWORD (10+ characters) together with INITIAL_SUPER_ADMIN_EMAIL and redeploy.
  // That account gets this password once and must change it at the next login. It applies again only if you change the value,
  // so after you have logged in you can delete the variable.
  const resetPw = process.env.SUPER_ADMIN_NEW_PASSWORD || '';
  if (superEmail && resetPw) {
    if (resetPw.length < 10) {
      console.log('\n[eventora] SUPER_ADMIN_NEW_PASSWORD is shorter than 10 characters, so it was ignored.\n');
    } else {
      const { createHash } = await import('node:crypto');
      const mark = createHash('sha256').update(`${superEmail}\n${resetPw}`).digest('hex');
      const done = await db.one(`select value from platform_settings where key = 'super_admin_reset_mark'`);
      if (done?.value !== mark) {
        const org = await db.one('select id from organizations limit 1');
        const role = await db.one(`select id from roles where key = 'super_admin'`);
        const hash = await hashPassword(resetPw);
        let user = await db.one('select id from users where lower(email) = $1', [superEmail]);
        if (user) {
          await db.query(
            `update users set password_hash = $2, status = 'active', must_change_password = true, temp_credential_expires_at = null, updated_at = now() where id = $1`,
            [user.id, hash]
          );
        } else {
          user = await db.one(
            `insert into users (email, password_hash, full_name, status, source, must_change_password) values ($1,$2,'Super Admin','active','admin_created',true) returning id`,
            [superEmail, hash]
          );
        }
        await db.query(`insert into memberships (user_id, role_id, org_id) values ($1,$2,$3) on conflict do nothing`, [user.id, role.id, org.id]);
        await db.query(
          `insert into platform_settings (key, value) values ('super_admin_reset_mark', $1) on conflict (key) do update set value = excluded.value, updated_at = now()`,
          [mark]
        );
        console.log(`\n[eventora] Password set for ${superEmail} from SUPER_ADMIN_NEW_PASSWORD. Log in with it, then choose your own password.\n`);
      }
    }
  }

  // Production first run: create the first Super Admin from INITIAL_OWNER_EMAIL.
  const email = (process.env.INITIAL_OWNER_EMAIL || '').trim().toLowerCase();
  if (email) {
    const existing = await db.one(
      `select 1 as x from memberships m join roles r on r.id = m.role_id where r.key = 'super_admin' limit 1`
    );
    if (!existing) {
      const org = await db.one('select id from organizations limit 1');
      const role = await db.one(`select id from roles where key = 'super_admin'`);
      const temp = randomPassword();
      const user = await db.one(
        `insert into users (email, password_hash, full_name, status, source, must_change_password, temp_credential_expires_at)
         values ($1,$2,'Super Admin','active','admin_created',true, now() + make_interval(hours => $3::int))
         on conflict ((lower(email))) do update set updated_at = now()
         returning id`,
        [email, await hashPassword(temp), String(TEMP_PASSWORD_HOURS)]
      );
      await db.query(
        `insert into memberships (user_id, role_id, org_id) values ($1,$2,$3)`,
        [user.id, role.id, org.id]
      );
      console.log(`\n[eventora] First Super Admin created. Email: ${email}  Temporary password: ${temp}\n`);
    }
  }
  await ensureBuiltInTemplates(db);
}

// The manager's own Excel planning sheet, kept as a saved template. Added once; delete it if you do not want it.
async function ensureBuiltInTemplates(db) {
  const mark = await db.one(`select value from platform_settings where key = 'builtin_templates_v1'`);
  if (mark) return;
  const org = await db.one('select id from organizations order by created_at limit 1');
  if (!org) return;
  const settings = cleanSettings({
    kind: 'evening', format: 'offline', guest_list_visibility: 'names',
    description: '',
    features: presetFor('evening'),
    plan: EXCEL_TEMPLATE.stages, checklist: EXCEL_TEMPLATE.checklist,
  });
  await db.query(
    `insert into event_templates (org_id, name, settings) values ($1,$2,$3::jsonb) on conflict do nothing`,
    [org.id, EXCEL_TEMPLATE_NAME, JSON.stringify(settings)]
  );
  await db.query(`insert into platform_settings (key, value) values ('builtin_templates_v1', '1') on conflict (key) do nothing`);
}

export async function seedDemoIfEmpty(db) {
  if (process.env.NODE_ENV === 'production' && process.env.SEED_DEMO !== '1') return;
  const n = await db.one('select count(*)::int as n from events');
  if (n.n === 0) await seedDemo(db);
  await ensureDemoPeople(db);
  await ensureSampleEvents(db);
}

// Sample events in each format, and one saved template. Added once to a demo database (also to one made earlier),
// and never again, so deleting them stays deleted.
async function ensureSampleEvents(db) {
  const mark = await db.one(`select value from platform_settings where key = 'sample_events_v1'`);
  if (mark) return;
  const org = await db.one('select id from organizations limit 1');
  const owner = await db.one(`select id from users where email = 'admin@eventora.test'`);
  if (!org) return;
  const samples = [
    { slug: 'product-launch-webinar', title: 'Product Launch Webinar', kind: 'evening', other: '', format: 'online', venue: '', url: 'https://meet.example.com/product-launch', status: 'open', vis: 'hidden', cap: 500,
      desc: 'A live online walkthrough of our newest release, with a Q&A at the end. Sample data.', start: '2027-05-06T16:00:00+05:30', end: '2027-05-06T17:30:00+05:30' },
    { slug: 'annual-partner-conference-2027', title: 'Annual Partner Conference 2027', kind: 'mice', other: '', format: 'hybrid', venue: 'Convention Centre, Mumbai', url: 'https://meet.example.com/partner-conference', status: 'open', vis: 'names_company', cap: 300,
      desc: 'Two days of keynotes and workshops. Join in Mumbai or follow the main stage online. Sample data.', start: '2027-09-14T09:30:00+05:30', end: '2027-09-15T18:00:00+05:30' },
    { slug: 'sharma-wedding-celebration', title: 'Sharma Wedding Celebration', kind: 'other', other: 'Wedding', format: 'offline', venue: 'Heritage Palace, Udaipur', url: '', status: 'draft', vis: 'hidden', cap: 220,
      desc: 'A three-day family wedding with guest travel and stay. Sample data.', start: '2027-11-20T10:00:00+05:30', end: '2027-11-22T23:00:00+05:30' },
    { slug: 'leadership-offsite-goa', title: 'Leadership Off-site, Goa', kind: 'mice', other: '', format: 'offline', venue: 'Beach Resort, Goa', url: '', status: 'draft', vis: 'names', cap: 40,
      desc: 'A two-day leadership retreat with managed travel and hotel. Sample data.', start: '2027-02-05T10:00:00+05:30', end: '2027-02-06T17:00:00+05:30' },
  ];
  let template = null;
  for (const e of samples) {
    if (await db.one('select 1 as x from events where org_id = $1 and slug = $2', [org.id, e.slug])) continue;
    const row = await db.one(
      `insert into events (org_id, slug, title, description, venue, starts_at, ends_at, status, guest_list_visibility, kind, kind_other, format, online_url, capacity)
       values ($1,$2,$3,$4,$5,$6::timestamptz,$7::timestamptz,$8,$9,$10,$11,$12,$13,$14) returning *`,
      [org.id, e.slug, e.title, e.desc, e.venue, e.start, e.end, e.status, e.vis, e.kind, e.other, e.format, e.url, e.cap]
    );
    await seedStandardPlan(db, row.id);
    await writeFeatures(db, row.id, presetFor(e.kind));
    if (e.slug === 'annual-partner-conference-2027') template = row;
  }
  if (template) {
    // Built here with the same connection: the seed runs inside a lock, so nothing may use the shared db handle.
    const stages = await db.rows('select id, name, description, due_on from event_stages where event_id = $1 order by position', [template.id]);
    const tasks = await db.rows('select stage_id, title, due_on from event_tasks where event_id = $1 order by position', [template.id]);
    const day = (d) => Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
    const base = day(new Date(template.starts_at));
    const off = (d) => (d ? Math.round((day(new Date(d)) - base) / 86400000) : null);
    const settings = cleanSettings({
      kind: template.kind, format: template.format, capacity: template.capacity, description: template.description,
      guest_list_visibility: template.guest_list_visibility, approval_required: template.approval_required,
      features: presetFor(template.kind),
      plan: stages.map((st) => ({ name: st.name, description: st.description, offset: off(st.due_on),
        tasks: tasks.filter((t) => t.stage_id === st.id).map((t) => ({ title: t.title, offset: off(t.due_on) })) })),
    });
    await db.query(
      `insert into event_templates (org_id, name, settings, created_by) values ($1,$2,$3::jsonb,$4) on conflict do nothing`,
      [org.id, 'Hybrid conference', JSON.stringify(settings), owner?.id ?? null]
    );
  }
  await db.query(
    `insert into platform_settings (key, value) values ('sample_events_v1', '1') on conflict (key) do nothing`
  );
}

// Demo Super Admin and Client logins. Also added to a demo database made before these roles existed.
async function ensureDemoPeople(db) {
  const demo = await db.one(`select id from events where slug = 'demo-summit-2027'`);
  if (!demo) return;
  const org = await db.one('select id from organizations limit 1');
  const roles = Object.fromEntries((await db.rows('select id, key from roles')).map((r) => [r.key, r.id]));
  const hash = await hashPassword(DEMO_PASSWORD);
  const make = async (email, name, company, title, roleKey, eventId) => {
    let u = await db.one('select id from users where lower(email) = $1', [email]);
    if (!u) {
      u = await db.one(
        `insert into users (email, password_hash, full_name, company, job_title, status, source, must_change_password)
         values ($1,$2,$3,$4,$5,'active','seed',false) returning id`,
        [email, hash, name, company, title]
      );
    }
    await db.query(`insert into memberships (user_id, role_id, org_id, event_id) values ($1,$2,$3,$4) on conflict do nothing`, [u.id, roles[roleKey], org.id, eventId]);
  };
  await make('superadmin@eventora.test', 'Sam Superadmin', 'Eventora', 'Platform lead', 'super_admin', null);
  await make('client@eventora.test', 'Chitra Client', 'Northwind Labs', 'Head of Events', 'client', demo.id);
  await make('eventmanager@eventora.test', 'Maya Eventmanager', 'Eventora', 'Event Manager', 'event_manager', null);
  await make('vendor@eventora.test', 'Vikas Vendor', 'Metro Cabs & Hotels', 'Operations', 'vendor', demo.id);
  await make('reception@eventora.test', 'Rhea Desk', 'Eventora', 'Registration desk', 'reception', demo.id);
  await make('intern@eventora.test', 'Ira Intern', 'Eventora', 'Intern', 'intern', demo.id);
  await make('hotelreception@eventora.test', 'Hana Hotel', 'Grand Hotel', 'Front office', 'hotel_reception', demo.id);
  // The demo team works for the Default client (the one the demo events belong to). Only people not yet in any client are added,
  // so moving a demo login to another client sticks.
  await db.query(
    `insert into client_members (client_id, user_id)
     select c.id, u.id from users u cross join clients c
      where c.is_default and u.email like '%@eventora.test'
        and exists (select 1 from memberships m join roles r on r.id = m.role_id where m.user_id = u.id and r.key not in ('super_admin','attendee'))
        and not exists (select 1 from client_members x where x.user_id = u.id)
     on conflict do nothing`
  );
  await ensureDemoTravelBudget(db, demo.id);
}

// Sample hotel and flight options, cab list, cab quotes and budget for the Demo Summit, added once (to a database made earlier too).
async function ensureDemoTravelBudget(db, eventId) {
  const mark = await db.one(`select value from platform_settings where key = 'demo_travel_budget_v1'`);
  if (mark) return;
  for (const key of ['flight', 'hotel', 'travel', 'hotel_flight', 'cab', 'budget']) {
    await db.query(`insert into event_features (event_id, feature_key, enabled) values ($1,$2,true) on conflict (event_id, feature_key) do update set enabled = true`, [eventId, key]);
  }
  await db.query(
    `insert into travel_options (event_id, kind, leg, name, on_date, dep_time, arr_time, distance, price, notes, chosen, position) values
     ($1,'flight','Delhi to Jaipur','AI 887','2027-03-17','07:00','08:10',  '', 4750, '', false, 1),
     ($1,'flight','Delhi to Jaipur','6E 2145','2027-03-17','09:00','10:05', '', 4052, 'Cheapest', true, 2),
     ($1,'flight','Delhi to Jaipur','QP 1719','2027-03-17','10:30','11:35', '', 4400, '', false, 3),
     ($1,'hotel','','Hotel Rajmahal','2027-03-17','','','2 km from the venue', 6200, 'Breakfast included', true, 1),
     ($1,'hotel','','Hotel Pink City','2027-03-17','','','750 m from the venue', 5175, '', false, 2)`,
    [eventId]
  );
  await db.query(
    `insert into cab_quotes (event_id, company, contact_name, contact_phone, cab_type, hours, km, availability, price, extra_hour_price, extra_km_price, toll_parking, night_charge, remarks, chosen) values
     ($1,'Metro Cabs','Vikas','+91 98100 11111','Innova Crysta',8,80,'Available both days',3800,350,14,300,500,'Driver in uniform',false),
     ($1,'City Rides','Pooja','+91 98100 22222','Dzire',8,80,'Available both days',2600,250,11,300,400,'',true)`,
    [eventId]
  );
  const lines = [['Photographer', 20000, 15000, 'Bank Transfer'], ['Cab Service', 15000, 10000, 'Bank Transfer'], ['Venue', 80000, 40000, 'Bank Transfer'], ['Hotel Rooms', 60000, 30000, 'CC'], ['Printing', 8000, 0, 'Cash/UPI']];
  let pos = 0;
  for (const [item, now, later, mode] of lines) await db.query('insert into budget_lines (event_id, item, immediate, later, payment_mode, position) values ($1,$2,$3,$4,$5,$6)', [eventId, item, now, later, mode, ++pos]);
  await db.query(
    `insert into budget_expenses (event_id, spent_on, category, sub_category, amount, gst_input, payment_mode, paid_by, repaid, tds, cc_spend, invoice_added, note) values
     ($1,'2027-02-10','Venue','Advance',50000,9000,'Bank Transfer','Eventora',0,0,false,true,''),
     ($1,'2027-02-20','Hotel Rooms','Deposit',30000,3600,'CC','',0,0,true,true,''),
     ($1,'2027-03-01','Printing','ID cards and leaflets',6500,990,'Cash/UPI','Kannha',0,0,false,false,'Bill to follow'),
     ($1,'2027-03-05','Photographer','Advance',20000,0,'Bank Transfer','Vanshaj',10000,2000,false,true,'')`,
    [eventId]
  );
  await db.query('update events set budget_total = 450000 where id = $1', [eventId]);
  await db.query(
    `update guests set needs_cab = true, pickup_address = 'Jaipur Airport, Arrivals', drop_address = 'Hotel Rajmahal', cab_remarks = 'Arrives 10:05'
      where id in (select id from guests where event_id = $1 order by full_name limit 3)`,
    [eventId]
  );
  await db.query(`insert into platform_settings (key, value) values ('demo_travel_budget_v1', '1') on conflict (key) do nothing`);
}

const ATTENDEES = [
  ['attendee@eventora.test', 'Rohan Attendee', 'Northwind Labs', 'Product Manager'],
  ['meera.kapoor@example.test', 'Meera Kapoor', 'Bluepeak Studio', 'Design Lead'],
  ['arjun.nair@example.test', 'Arjun Nair', 'Orbit Systems', 'Engineer'],
  ['sneha.rao@example.test', 'Sneha Rao', 'Finch & Co', 'Marketing Head'],
  ['karan.mehta@example.test', 'Karan Mehta', 'Lumen Retail', 'Operations'],
  ['divya.iyer@example.test', 'Divya Iyer', 'Harbor Health', 'Founder'],
  ['vikram.singh@example.test', 'Vikram Singh', 'Skyline Realty', 'Sales Director'],
  ['ananya.bose@example.test', 'Ananya Bose', 'Pixel Forge', 'Developer'],
  ['imran.sheikh@example.test', 'Imran Sheikh', 'Cedar Logistics', 'Analyst'],
  ['tanvi.joshi@example.test', 'Tanvi Joshi', 'Brightside Media', 'Producer'],
];

async function seedDemo(db) {
  const org = await db.one('select id from organizations limit 1');
  const roles = Object.fromEntries((await db.rows('select id, key from roles')).map((r) => [r.key, r.id]));
  const hash = await hashPassword(DEMO_PASSWORD);

  const mkUser = async (email, name, company = '', title = '') =>
    (
      await db.one(
        `insert into users (email, password_hash, full_name, company, job_title, status, source, must_change_password)
         values ($1,$2,$3,$4,$5,'active','seed',false) returning id`,
        [email, hash, name, company, title]
      )
    ).id;

  const adminId = await mkUser('admin@eventora.test', 'Aarav Admin', 'Eventora', 'Event Manager');
  const photoId = await mkUser('photographer@eventora.test', 'Pia Photographer', 'Freelance', 'Photographer');

  const mkEvent = (slug, title, description, venue, start, end, status, vis) =>
    db
      .one(
        `insert into events (org_id, slug, title, description, venue, starts_at, ends_at, status, guest_list_visibility)
         values ($1,$2,$3,$4,$5,$6::timestamptz,$7::timestamptz,$8,$9) returning id`,
        [org.id, slug, title, description, venue, start, end, status, vis]
      )
      .then((r) => r.id);

  const demo = await mkEvent(
    'demo-summit-2027',
    'Eventora Demo Summit 2027',
    'A one-day summit for event and marketing teams: talks, live polls and networking. This is demo data for localhost.',
    'Main Hall, Jaipur',
    '2027-03-18T10:00:00+05:30',
    '2027-03-18T18:00:00+05:30',
    'open',
    'names_company'
  );
  const meetup = await mkEvent(
    'founders-meetup-2027',
    'Founders Meetup 2027',
    'An evening meetup for founders. Demo data.',
    'Rooftop Lounge, Delhi',
    '2027-04-09T18:30:00+05:30',
    '2027-04-09T21:30:00+05:30',
    'open',
    'names'
  );
  const launch = await mkEvent(
    'launch-night-2027',
    'Launch Night 2027',
    'A draft event that is not public yet. Demo data.',
    'To be confirmed',
    '2027-06-12T19:00:00+05:30',
    '2027-06-12T22:00:00+05:30',
    'draft',
    'hidden'
  );
  await seedStandardPlan(db, demo, { doneUpTo: 8 });
  await seedStandardPlan(db, meetup, { doneUpTo: 4 });
  await seedStandardPlan(db, launch, { doneUpTo: 1 });

  // Agenda, contacts, guests
  await db.query(`update events set agenda = $2 where id = $1`, [demo, [
    '10:00  Registration and coffee',
    '10:45  Opening keynote: the next ten years of events (Dr. Leela Menon)',
    '11:45  Panel: sponsors, budgets and proof of value',
    '12:45  Lunch and networking',
    '14:00  Workshop: running live polls that people answer (Aarav Admin)',
    '16:30  Closing session and feedback',
  ].join('\n')]);
  await db.query(
    `insert into event_contacts (event_id, name, role_title, phone, email, category, show_public, position) values
     ($1,'Sana Staff','Event coordinator','+91 98765 00001','sana@eventora.test','Event day',true,0),
     ($1,'Help desk','Registration and access','+91 98765 00002','help@eventora.test','Registration',true,1)`,
    [demo]
  );
  const guests = [
    ['Dr. Leela Menon', 'Menon Institute', 'leela@example.test', 'confirmed'],
    ['Sameer Gupta', 'Gupta & Sons', 'sameer@example.test', 'invited'],
    ['Nisha Pillai', 'Cloudline', 'nisha@example.test', 'confirmed'],
    ['Rahul Desai', 'Sunrise Events', 'rahul@example.test', 'invited'],
    ['Farah Khan', 'Studio Farah', 'farah@example.test', 'confirmed'],
    ['Anil Kumar', 'Kumar Ventures', 'anil@example.test', 'invited'],
  ];
  for (const g of guests) {
    await db.query(`insert into guests (event_id, full_name, company, email, status) values ($1,$2,$3,$4,$5)`, [demo, ...g]);
  }

  // Attendees and registrations
  const attendeeIds = [];
  for (const [email, name, company, title] of ATTENDEES) {
    attendeeIds.push(await mkUser(email, name, company, title));
  }
  for (const uid of attendeeIds) {
    await db.query(`insert into registrations (event_id, user_id, status) values ($1,$2,'confirmed')`, [demo, uid]);
    await db.query(`insert into memberships (user_id, role_id, org_id, event_id) values ($1,$2,$3,$4)`, [uid, roles.attendee, org.id, demo]);
  }
  // Spread sign-ups over the last two weeks so the overview chart has a shape.
  const regRows = await db.rows(`select id from registrations where event_id = $1 order by id`, [demo]);
  for (const [i, r] of regRows.entries()) {
    await db.query(`update registrations set created_at = now() - make_interval(days => $2::int, hours => $3::int) where id = $1`, [r.id, (i * 5) % 14, (i * 3) % 20]);
  }
  await db.query(`update events set capacity = 150 where id = $1`, [demo]);
  await db.query(`update events set capacity = 80 where id = $1`, [meetup]);
  // A second event for the demo attendee
  await db.query(`insert into registrations (event_id, user_id, status) values ($1,$2,'confirmed')`, [meetup, attendeeIds[0]]);
  await db.query(`insert into memberships (user_id, role_id, org_id, event_id) values ($1,$2,$3,$4)`, [attendeeIds[0], roles.attendee, org.id, meetup]);
  await db.query(`update registrations set status = 'waitlisted' where event_id = $1 and user_id = $2`, [demo, attendeeIds[9]]);

  // Team memberships
  await db.query(`insert into memberships (user_id, role_id, org_id) values ($1,$2,$3)`, [adminId, roles.admin, org.id]);
  await db.query(`insert into memberships (user_id, role_id, org_id) values ($1,$2,$3)`, [photoId, roles.photographer, org.id]);

  // A little history so the activity feed is not empty on first run.
  const demoAudit = [
    [adminId, 'event.created', 'event', demo, 'days', 12],
    [adminId, 'event.updated', 'event', demo, 'days', 9],
    [adminId, 'user.invited', 'user', photoId, 'days', 6],
    [adminId, 'poll.created', 'poll', demo, 'days', 3],
    [adminId, 'poll.open', 'poll', demo, 'hours', 2],
  ];
  for (const [actor, action, entity, entityId, unit, n] of demoAudit) {
    await db.query(
      `insert into audit_log (actor_id, action, entity, entity_id, created_at) values ($1,$2,$3,$4, now() - make_interval(${unit} => $5::int))`,
      [actor, action, entity, String(entityId), n]
    );
  }

  // Polls: one open (with some votes), one still a draft
  const poll1 = (
    await db.one(`insert into polls (event_id, question, status) values ($1,'Which topic should the closing session cover?','open') returning id`, [demo])
  ).id;
  const opts = [];
  for (const [i, label] of ['AI in events', 'Sponsorship and ROI', 'Hybrid and virtual events', 'Attendee experience'].entries()) {
    opts.push((await db.one(`insert into poll_options (poll_id, label, position) values ($1,$2,$3) returning id`, [poll1, label, i])).id);
  }
  const voteChoices = [0, 0, 1, 3, 0, 2, 3, 1];
  for (const [i, c] of voteChoices.entries()) {
    await db.query(`insert into poll_votes (poll_id, option_id, user_id) values ($1,$2,$3)`, [poll1, opts[c], attendeeIds[i + 1]]);
  }
  const poll2 = (
    await db.one(`insert into polls (event_id, question, status) values ($1,'How did you hear about this summit?','draft') returning id`, [demo])
  ).id;
  for (const [i, label] of ['Email', 'Social media', 'A colleague', 'Search'].entries()) {
    await db.query(`insert into poll_options (poll_id, label, position) values ($1,$2,$3)`, [poll2, label, i]);
  }

  // Feedback form (open) with a few responses
  const form = (
    await db.one(`insert into feedback_forms (event_id, title, status, anonymous) values ($1,'Tell us about the summit','open',false) returning id`, [demo])
  ).id;
  const qs = [];
  for (const [i, [prompt, kind]] of [
    ['How would you rate the summit overall?', 'rating'],
    ['How useful were the talks?', 'rating'],
    ['What should we do differently next time?', 'text'],
  ].entries()) {
    qs.push((await db.one(`insert into feedback_questions (form_id, prompt, kind, position) values ($1,$2,$3,$4) returning id`, [form, prompt, kind, i])).id);
  }
  const sample = [
    [5, 4, 'More time for networking.'],
    [4, 4, 'Great speakers. Lunch queue was long.'],
  ];
  for (const [i, [a, b, t]] of sample.entries()) {
    const resp = (await db.one(`insert into feedback_responses (form_id, user_id) values ($1,$2) returning id`, [form, attendeeIds[i + 1]])).id;
    await db.query(`insert into feedback_answers (response_id, question_id, rating) values ($1,$2,$3)`, [resp, qs[0], a]);
    await db.query(`insert into feedback_answers (response_id, question_id, rating) values ($1,$2,$3)`, [resp, qs[1], b]);
    await db.query(`insert into feedback_answers (response_id, question_id, text_value) values ($1,$2,$3)`, [resp, qs[2], t]);
  }

  await seedTravelDemo(db, demo, attendeeIds);
  await syncGuestsForEvent(db); // confirmed registrations also show on the Guests tab

  console.log('\n[eventora] Demo data loaded. Log in with superadmin@eventora.test / admin@eventora.test / reception@eventora.test / photographer@eventora.test / intern@eventora.test / attendee@eventora.test, password ' + DEMO_PASSWORD + '\n');
}

// Travel demo for the Demo Summit: two guest groups, a shared itinerary, and a flight and hotel for the demo attendee.
async function seedTravelDemo(db, eventId, attendeeIds) {
  const g1 = (await db.one(`insert into event_groups (event_id, name, position) values ($1,'Group A',0) returning id`, [eventId])).id;
  const g2 = (await db.one(`insert into event_groups (event_id, name, position) values ($1,'Group B',1) returning id`, [eventId])).id;
  for (const [i, uid] of attendeeIds.entries()) {
    await db.query(`update registrations set group_id = $3 where event_id = $1 and user_id = $2`, [eventId, uid, i < 5 ? g1 : g2]);
  }
  const items = [
    [null, 'pickup', 'Airport pickup', '2027-03-17T14:00:00+05:30', 'Jaipur Airport, Arrivals', 'Look for the Eventora board.'],
    [null, 'hotel', 'Hotel check-in', '2027-03-17T16:00:00+05:30', 'Hotel Rajmahal', 'Carry the ID you uploaded.'],
    [null, 'meal', 'Welcome dinner', '2027-03-17T20:00:00+05:30', 'Garden Lawn', ''],
    [g1, 'transfer', 'Group A coach to the venue', '2027-03-18T09:15:00+05:30', 'Hotel lobby', 'Leaves on time.'],
    [g2, 'transfer', 'Group B coach to the venue', '2027-03-18T09:30:00+05:30', 'Hotel lobby', 'Leaves on time.'],
    [null, 'session', 'Opening keynote', '2027-03-18T10:45:00+05:30', 'Main Hall', ''],
  ];
  for (const [g, type, title, at, loc, notes] of items) {
    await db.query(
      `insert into itinerary_items (event_id, group_id, type, title, starts_at, location, notes) values ($1,$2,$3,$4,$5::timestamptz,$6,$7)`,
      [eventId, g, type, title, at, loc, notes]
    );
  }
  const me = attendeeIds[0];
  await db.query(
    `insert into travel_bookings (event_id, user_id, kind, provider, reference, details, starts_at, ends_at) values
     ($1,$2,'flight','IndiGo','6E 2145','Delhi to Jaipur, seat 14C','2027-03-17T11:30:00+05:30','2027-03-17T12:40:00+05:30'),
     ($1,$2,'hotel','Hotel Rajmahal','HR-48213','Deluxe room, breakfast included','2027-03-17T14:00:00+05:30','2027-03-19T11:00:00+05:30')`,
    [eventId, me]
  );
  await db.query(
    `insert into travel_bookings (event_id, user_id, kind, provider, reference, details, starts_at, ends_at, from_place, to_place, driver_name, driver_phone, vehicle_no)
     values ($1,$2,'cab','Metro Cabs','','Toyota Innova Crysta','2027-03-17T14:00:00+05:30','2027-03-17T14:40:00+05:30','Jaipur Airport, Terminal 2 (Arrivals)','Hotel Rajmahal, Jaipur','Ramesh Kumar','+91 98290 12345','RJ 14 TA 2045')`,
    [eventId, me]
  );
  await db.query(`update events set google_review_url = 'https://g.page/r/eventora-demo/review' where id = $1`, [eventId]);
  await writeFeatures(db, eventId, [...presetFor('mice'), 'polls']);
}
