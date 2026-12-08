# Eventrix build notes (history)

These are the notes of the Eventrix app that Eventora was built from. Everything described here still applies to Eventora unless README.md says otherwise. Names and demo logins in this file are the old ones: use `eventora.test` emails and the password `Eventora@123`.

# Eventrix

Eventrix is the event management app Avacast uses: registration, attendee portal, event-day check-in and a role-based admin dashboard (Indigo theme, shadows and light animations). Next.js 16 (App Router), JavaScript, Postgres.
Built to run entirely on localhost first, then move to a subdomain (for example events.avacast.co).

## Run it

Needs Node 20 or newer. No Docker and no database install.

```bash
npm install
npm run dev
```

Open http://localhost:3000. On first start the app creates its own local Postgres in `./data` (PGlite), applies the migrations and loads demo data.
`npm run reset` deletes `./data` so you start fresh.

### Demo logins (password for all: `Avacast@123`)

| Email | Role | Lands on |
| --- | --- | --- |
| superadmin@avacast.test | Super Admin (everything, plus the Platform page; the only role that can add or change Super Admins) | /admin |
| owner@avacast.test | Owner (everything except Platform; roles matrix and audit log) | /admin |
| admin@avacast.test | Admin (plans and runs events, manages users and passwords, emails) | /admin |
| staff@avacast.test | Staff for the Demo Summit only (dashboard, registrations, guests, check-in, poll controls) | /staff |
| photographer@avacast.test | Photographer (placeholder page for now) | /photographer |
| client@avacast.test | Client / partner for the Demo Summit (read-only view of their event) | /client |
| attendee@avacast.test | Attendee (portal, vote, feedback) | /portal |

### Try the registration flow

1. Open http://localhost:3000/e/demo-summit-2027 and register with any email. You choose your own password on the form (minimum 8 characters). No password is emailed.
2. Log in at /login with that email and password.
3. Open the event, vote in the live poll, send feedback.
4. In a second browser, log in as staff@ or admin@ and open the poll controls. Results update every 3 seconds.

### Passwords

- Attendees choose their password when they register.
- Owners and Admins can set anyone's password (except an owner's, for Admins) from Users, open the person, Set password. No email is sent and the person is not forced to change it.
- Adding a team member or a registration in the admin has an optional Password box. Leave it empty to email a temporary password instead (valid 48 hours, forced change on first login).
- Someone who already has an account keeps their existing password when they register for another event.
- Emails (including "Forgot password") are saved at http://localhost:3000/dev/mailbox on localhost.

### Import from Excel / CSV, and bulk email

Until the avacast.co WordPress form is connected, bring registrations in from a spreadsheet:

1. Open an event, Registrations tab, Import from Excel or CSV. Download the sample sheet (columns: Full name, Email, Phone, Company, Job title, Status, Password). Header names are matched loosely, so exports with "Mobile", "Organisation", "Designation" or separate First name / Last name also work. Only Email is required. Extra columns are ignored and listed in the report.
2. Upload the .xlsx or .csv (up to 1000 rows, 5 MB). Choose the status for people who have none in the sheet, and either "Email each new person a temporary login now" or "Do not email yet".
3. The report shows who was registered, who already existed, and each skipped row with the reason (no email, bad email, repeated in the file, unknown status, password shorter than 8).
4. A Password column sets that person's own password and nothing is emailed for them.
5. The Guests tab has the same import (Name, Company, Email, Status).

The Email tab (needs the `email.send` permission, given to Owner and Admin) sends one message to a group (all, confirmed, pending, waitlisted, not checked in, checked in, guest list) plus any extra addresses you paste. Five samples are provided: invitation, login credentials, reminder, event day, thank you. Merge fields: `{{name}} {{email}} {{company}} {{event}} {{date}} {{venue}} {{status}} {{password}} {{expires}} {{login_url}} {{register_url}} {{forgot_url}}`.

- If the subject or message contains `{{password}}`, each person gets their own new temporary password at send time (valid 48 hours, change forced on first login). Team accounts are never touched. Tick "only people who have not logged in yet" to leave everyone else alone. People without an account (extras, guests) are skipped for login emails.
- "Send a test to me" mails only you, tagged [TEST], with a sample password, and does not change your own password.
- One send is limited to 500 recipients. On localhost every email is saved at /dev/mailbox (latest 50) and /admin/emails.

## What is in this build

**Look.** "Paper and ink": a warm paper background, ink text, one indigo accent and a coral spark. Flat cards, a serif for headings, almost no motion. Colours are CSS variables at the top of `app/globals.css`.

**Event plan.** Creating an event gives it a standard plan: four stages (Plan, Promote, Run, Wrap up) with a checklist in each. On the event's Plan tab, rename, reorder, add or remove stages and tasks, assign a task to a team member, set due dates and tick tasks off. The overview shows plan progress for every event.

**Admins manage people.** Admin can edit users, set or reset passwords, activate or deactivate accounts and give the Staff, Photographer or custom roles. Admin cannot change an owner account or give the Owner or Admin role. Only the Owner opens Roles & access and the audit log.

**Dashboard shell.** A sidebar that changes with the signed-in role (Owner/Admin see Overview, Events, Users, Emails; Owner also Roles and Audit; Staff see their event's check-in desk; attendees see their portal). Cards lift on hover, bars grow in, and the live poll badge pulses. Animations switch off for people who prefer reduced motion.

**Everything is editable in place.** Open an event and use the tabs:

- Details: title, dates, venue, capacity, status, guest-list visibility. A draft event with no registrations can be deleted.
- Registrations: add people (a login is emailed) or import a sheet, edit name/company/phone/status inline, check in, remove.
- Guests, Agenda, Contacts: add, edit and remove rows inline.
- Polls: edit the question, add/rename/remove options (options with votes cannot be removed), open and close.
- Feedback: edit the form, add/edit/remove questions (answered questions are protected).

**Users and roles.** Edit a person's profile, add or remove roles (org-wide or for one event), disable/enable, resend login. The Roles page is a permissions matrix: tick what each role can do, create your own roles (for example Volunteer), delete a custom role once nobody has it. The Owner column is locked, and built-in roles cannot be deleted.

**Event day.** Staff (and anyone with the check-in permission) can check people in and undo it. Waitlisted people cannot be checked in. Photographers and attendees are refused even if they replay the request.

Also: registration with a temporary password and forced change, attendee portal (agenda, contacts, guest list, one vote per poll, feedback), CSV export, email templates and sent log, audit log, and database views `v_attendee_portal`, `v_guest_list`, `v_poll_results`, `v_event_dashboard`, `v_registrations_daily`, `v_feedback_summary`.

## Event format and templates (update 6)

**Format.** Every event is Offline (in person), Online or Hybrid. Choose it on the New event form and change it later on the event's Details tab. The form shows only what applies: a venue for Offline and Hybrid, a join link for Online and Hybrid. The join link is never shown on the public page. Confirmed guests see a "Join online" card in their portal, and it is also available as `{{join_link}}` in email templates and in the calendar invite.

**Event type.** Choose Evening event, MICE / off-site or Other (please describe). For Other, type a short description; it is required.

**Web address.** The event's web address is created from its title. If the title is used before, a number is added (`-2`, `-3`). The old "Web address" field is gone from the form.

**Templates.** On an event's Setup tab, "Save as a template" stores its type, format, capacity, description, approval and guest-list settings, switched-on modules, and the plan (stages and tasks, as days before or after the start). Saving under an existing name replaces that template. When you create an event, "Start from" copies a template, and the plan dates are moved to the new start date. Templates are shared across the organisation. Anyone with the `event.create` permission can save, use or delete them. Deleting a template does not change events made from it. This needs migration `008_event_format_templates`, which runs automatically on the first request.

**Sample events.** A local or demo database (and any production database started with `SEED_DEMO=1`) gets four sample events once: Product Launch Webinar (online), Annual Partner Conference 2027 (hybrid), Sharma Wedding Celebration (type Other, offline) and Leadership Off-site, Goa (offline), plus a "Hybrid conference" template. They are added only once, so deleting them keeps them deleted. A normal production database gets none.

## Replacing the manager's Excel sheet (update 7)

Eventrix now does what the manager's Excel workbook did by hand.

**Task tracker.** Every plan task has a status (Pending, Initiated, Work in progress, Almost done, Done, Not required), a "depends on" note (Client, Vendor, Calling Team or a person) and an assignee. Every stage has a priority (1 to 4). The Plan tab shows how many tasks are in each status, how many are overdue and how many are due in the next 7 days. Done and Not required both count as finished.

**Built-in template.** "Client event checklist (from Excel)" holds the manager's own list: 23 stages, about 170 tasks with who each depends on, and the 93-item event-flow checklist. Choose it under "Start from" when you create an event; every date is worked out from the event date (for example, venue tasks 45 days before). It is added once and you can edit or delete it. The short standard plan is still the default.

**Event-day checklist.** A Checklist tab with three parts (Before the event, Event day, After the event). Items are grouped by section (Registration desk, Venue, Cab service...), each with an owner and a tick. "Use the standard checklist" fills an empty one.

**Save as a template.** On the Plan tab, the Checklist tab and the Setup tab. It keeps the plan (stages, tasks, priorities, dependencies), the checklist, and the event's type, format and features.

**Guests.** Each guest can have a designation, who invited them, Guest or Host, a cab flag, and a reason if they did not attend. The tab counts Attended, Not attended, Using a cab, Companies, Hosts arrived and Guests arrived by itself (the sheet used COUNTIF). Guests ticked "Cab" appear in a Cab pickup list with pick-up and drop addresses, and "Download for the cab vendor" gives the CSV that was sent to the cab company. The guest import accepts the manager's column names (Business Email, Mobile Number, Arrival Status Yes/No, Invited By, Type, Cab, Pickup Address, Drop Address). Needs migration `009_tracker_checklist`, which runs automatically on the first request.

**Hosts tab.** Next to Guests there is a Hosts tab for your own side (the people hosting the event). It works like the guest list (contact details, arrival status, cab, reason if absent); the Type column moves someone between Guests and Hosts. Import and the cab pickup list stay on the Guests tab (the cab list includes hosts who need a cab).

**Update 8 (needs migration `010_checklist_status_registration_guests`, automatic).**
- *Registrations to Guests.* When a registration becomes Confirmed (accepted, added as confirmed, imported as confirmed) or checked in, the person is added to the Guests tab; if they were already invited by hand with the same email, that row is linked and moved to Confirmed instead of duplicated. Cancelled, rejected, waitlisted or pending-again registrations take the auto-added guest away (a guest you added yourself stays). Existing confirmed registrations are copied over once by the migration. Everyone in a registration import also shows in the Database tab (it lists registrations of every status except cancelled and rejected).
- *Agenda* is now a text box on the Details tab (one line per session); the Agenda tab is gone. Old sessions are copied into the text box by the migration. Guests see it on the event page, in their portal and in the event-day view.
- *Documents tab:* everyone confirmed is listed, and the team can upload an ID for a guest (type, file, a tick that the guest agreed, optionally "already checked, mark verified"). Guests still upload their own from the portal.
- *Checklist:* each item has a status (same six as plan tasks) and a free-text "Managed by"; the section is shown as the card heading instead of a column.
- *Plan rows* use symbols: a progress ring for status, a link for "depends on", a person (initials once assigned), a calendar for dates, save and bin icons. Hover shows the full text.
- *Setup:* features are toggle cards; Save setup sits in a bar at the bottom of the card.

**Update 9.** *Modules per event:* switching a module off in Setup removes its tab for that event (Itinerary, Contacts, Polls, Feedback, Checklist, Travel, Documents), hides it from the guest portal and the event-day view, and sends anyone opening its address to Setup with a note. The data is kept. *Home page:* before login, `/` lists the open events as cards (date, title, place, short description); a card opens the public event page with everything and the registration form. Draft and closed events are not listed. Signed-in people still land on their own home.

**Update 10.** *Logo and favicon:* the Eventrix mark (a ticket-shaped E with an orange dot) now appears in the top bar, sign-in screens and admin sidebar (`components/Logo.js`). Favicons come from `app/icon.svg`, `app/favicon.ico` and `app/apple-icon.png`; `app/manifest.js` plus `public/icon-192.png` and `public/icon-512.png` make the site installable. Spare logo files are in `public/` (`logo-horizontal.svg`, `logo-horizontal-dark.svg`).

**Update 11.** *Polish and safety:* wide tables (registrations, guests, itinerary, travel, contacts) no longer clip: the Actions column stays pinned on the right, row actions are compact icons, and the registrations list fits on one screen. Friendly error, 404 and server-problem pages. Safety headers on every page. Login, forgot-password, registration and landing-page sync limits are now counted in the database (`rate_limits`, migration 011), so they hold on Vercel. The Emails page shows whether sending is switched on and has a "Send me a test email" button. Automated checks now live in `tests/` (`bash tests/run.sh all`).

**Update 12 (patch 07).** *One plan, travel, budget, roles and a new look:* the Checklist is merged into **Plan** (migration 012 moves old checklist rows into "Before the event / Event day / After the event" stages). Each task has a Group, a free-text "Managed by" and a "Shown when" module; tasks hide when their module is off. New tabs **Hotel & flights** (compare options, pick one), **Cab** (cab list for the vendor, vendor quotes, pick one) and **Budget** (estimate lines with immediate/later funds, expenses with GST, payment mode, paid by, TDS and invoice, totals, category pivot, budget vs spent vs profit, CSV export). New permissions `budget.view`, `budget.manage`, `vendor.view`; new roles **Event manager**, **Client** (view only) and **Cab / hotel vendor** (own portal at `/vendor`, sees only what a vendor needs, edits only its own quotes). Super Admin > Platform > **Test logins** creates test accounts for these roles on the live site. CSV exports neutralise spreadsheet formulas. The interface has a new indigo theme and a slide-in menu on phones (`components/MobileNav.js`).

**Update 13 (patch 08).** *Reception desk, quotes library, separate Plan and Checklist:* every delete now asks first in a pop-up. Plan and Checklist are separate tabs again, each switched on or off from a card in Setup. Cards fold from the arrow at their top right. The left menu collapses to icons (like YouTube) from a button in the sidebar, just right of the logo, and remembers the choice. Badge and muted-text contrast fixed. Login emails are sent from the **Guests** tab (confirmed guests only), not from Registrations. New role **Reception desk** with a check-in screen at `/reception` for guests and hosts. The Cab pickup card is gone from Guests. **Budget & quotes** in the left menu holds every vendor quote once; each event's Budget tab adds lines from it. Flights and hotels have number, times, address, check-in/out and room, and can be given to several guests at once. Migration 013. **Also in patch 09:** Budget and quotes has three sub-tabs (Venue and hotels, Meals and drinks, Gifts; an Other tab appears for cabs and anything else), each with search, a category filter, sorting and a hide-expired switch. Every tab, plus Registrations, Guests, Hosts, each event's Budget lines, Hotel & flights and Itinerary, has an always-visible *Import from Excel or CSV* card with a sample sheet (`/admin/budget/template`, `/admin/events/<slug>/template?kind=hosts|budget_lines|hotel_flights|itinerary`). Column names can carry units in brackets, like "Needed now (Rs)".

## People database

Admin, Owner and Super Admin get a **Database** item in the sidebar: one row per email address, built from every registration and every guest list across all events (cancelled and rejected registrations and guests without an email are left out). Filter by event, registered / guest list, attended or never attended, and contact status; search by name, email or company. **Download CSV** gives exactly what the filter shows. **Do not contact** marks a person across every event; they are hidden by default and left out of the CSV. Permissions: `database.view` and `database.export` (tick them for other roles on the Roles page). Guests now also carry a phone number; the guest import sheet is Name, Email, Phone, Company, Status.

## Event platform (update 3)

**Two kinds of event.** Evening events and MICE / off-site events with managed travel. The kind only chooses which modules start switched on; every module can be switched per event on the Setup tab.

**Super Admin.** A level above Owner. Only a Super Admin opens the Platform page (organisation name, ID-document retention, public-registration and landing-sync switches, system status, expired-document purge) and only a Super Admin can add, edit, disable or reset another Super Admin. Nobody can remove or disable the last Super Admin. Owners and Admins cannot give or take the Super Admin role, and the permissions matrix cannot lock the Super Admin out. Set the first one with `INITIAL_SUPER_ADMIN_EMAIL`.

**Per event:** Setup (kind, switches, landing-page links, "Others" items, approval, review link, sync key), Itinerary (for everyone, a group or one guest, with a "what is next" card for guests), Travel (flights and hotel per guest), ID documents (guest uploads with consent, encrypted, reviewed by staff, deleted automatically), guest groups with support contacts (WhatsApp and an escalation contact), registration approval (Accept / Reject, acceptance email with a calendar invite), and a Client / partner login with a read-only view.

**ID documents.** Aadhaar and PAN are sensitive personal data. Files are encrypted in the database, only served through a permission check, deleted after the retention period, and the guest must tick a consent box. Check your legal and privacy position before using this with real guests, or switch the module off for the event.

**Landing-page sync.** `POST /api/events/<slug>/register` with `Authorization: Bearer <event sync key>` and JSON `{ "email", "full_name", "company", "phone" }` creates the registration and sends the login or pending email.

Not built yet: a social wall page and photo upload (the photographer page is a placeholder), delay notifications, OTP login, PWA, selfie search, referral links, credit monitor.

## Settings (`.env.local`, see `.env.example`)

| Variable | Purpose |
| --- | --- |
| `AUTH_SECRET` | Signs login cookies. Required in production. |
| `APP_URL` | Used for links in emails. |
| `DATABASE_URL` | Use a hosted Postgres instead of the local one. |
| `SMTP_URL` | Send real email. Without it, emails only appear in /dev/mailbox. |
| `COOKIE_DOMAIN` | `.avacast.co` shares the login between the site and the subdomain. |
| `INITIAL_SUPER_ADMIN_EMAIL` | Creates the first Super Admin (a temporary password is emailed). |
| `DOCUMENTS_KEY` | Encrypts uploaded ID documents. Defaults to a key derived from `AUTH_SECRET`. |
| `INITIAL_OWNER_EMAIL` | Production: creates the first owner (a temporary password is emailed). |

## Moving to production (including Vercel)

The embedded database writes to `./data`, so it only works on a computer or server with a normal disk. **Vercel has no writable disk, so the app needs a hosted Postgres there.** Without `DATABASE_URL` it stops with a clear message instead of crashing on `mkdir './data'`.

1. Create a hosted Postgres (Neon, Supabase or Vercel Postgres) and copy its connection string. On Vercel, prefer the pooled one.
2. In Vercel, open Project > Settings > Environment Variables and add:
   - `DATABASE_URL` (the connection string; add `DATABASE_SSL=1` if the host asks for SSL and the string has no `sslmode`)
   - `AUTH_SECRET` (a long random string, required in production)
   - `APP_URL` (for example `https://eventrix-gules.vercel.app`)
   - `INITIAL_SUPER_ADMIN_EMAIL` (your email; the temporary password is printed once in the Vercel function logs, so also set `SUPER_ADMIN_NEW_PASSWORD` to choose the first password yourself)
   - Optional: `SMTP_URL`, `MAIL_FROM`, `DOCUMENTS_KEY`, `COOKIE_DOMAIN`. Set `SEED_DEMO=1` only if you want demo events and demo logins.
3. Redeploy. Migrations run on the first request, and concurrent cold starts are serialised with a database lock.
4. Elsewhere: `npm run build` then `npm start`, behind HTTPS. `/dev/mailbox` is switched off in production.

**Locked out, or the temporary password has expired?** Temporary passwords last a limited time and are only printed once. In Vercel add `SUPER_ADMIN_NEW_PASSWORD` (10+ characters) next to `INITIAL_SUPER_ADMIN_EMAIL`, redeploy, open the site, then log in with that email and password and choose your own. It applies once per value, so you can delete the variable afterwards.

The first page is the login page. Public event pages (`/e/<slug>`) stay open for registration links.

Vercel limits: a request body can be about 4.5 MB, so uploads and imports are capped at 4 MB. Login attempt limiting is per server copy.

## Known limits

- Login attempt limiting is kept in memory: fine for one server, needs a shared store if you run several.
- Poll results refresh by polling every 3 seconds. Swap for server-sent events or a realtime service if you need instant updates.
- Event times are entered and shown in IST.

## Where things are

- `lib/migrations.js` database schema and views (001 foundation, 002 dashboard, 003 plan, 004 import runs and email.send, 005 event platform, 006 people database). Add new entries at the end, never edit shipped ones.
- `lib/catalog.js` the list of permissions and built-in roles. New permission = add it here, then tick it in the Roles page.
- `components/Dash.js`, `app/globals.css` the dashboard shell and Indigo theme (colours are CSS variables at the top of the file).
- `lib/spreadsheet.js` reads .xlsx/.csv and builds the sample sheets. `app/actions/imports.js` and `app/actions/bulkmail.js` do the import and the bulk send.
- `lib/seed.js` roles, permissions, email templates, demo data.
- `lib/permissions.js`, `lib/guard.js` permission checks.
- `app/actions/*.js` server actions (every export is callable from the browser, so each one checks permissions).


## Update 14 (patch 12)
- New event form: Agenda box (saved with the event), narrower fields, shorter event-type names.
- Import from Excel is a button that opens a pop-up, on Registrations, Guests, Hosts, Budget & quotes, event Budget, Hotel & flights and Itinerary. The registration login options sit inside a closed "More options".
- Registrations: the blue tick is gone. Set Status to "confirmed" and press Save: this accepts the person and sends the access email with the calendar invite.
- Wide tables scroll sideways with a visible bar and the first column (name) stays in place.
- The Delete event, Connect a landing page and (empty) Others cards start folded.
- When the menu is folded to icons, the menu button is replaced by a small arrow right of the logo.

## Update 15 (patch 13)
- Checklist has tabs again: Before the event / On the event day / After the event (and Other sections when there are any), each with its done count. Adding a section keeps you on the tab you are in.
- New event and Details forms use fewer rows: Title is wider, Description and Agenda sit side by side.
- The Capacity (seats) box and drop-downs are narrower.

## Update 16 (patch 14)
- The "Import from Excel" feature is removed from every page (guests, hosts, registrations, budget, quotes, hotel, itinerary), together with the sample sheets.
- New: **Duplicate this event** (Details tab). It makes a new draft with the same details, setup (feature switches), plan and checklist. Every task starts again as pending. Guests, registrations, hosts, contacts, polls, feedback, itinerary, hotel, budget and documents start empty.

## Update 17 (patch 15)
- Setup: "Save as a template" and "Others" start folded.
- Checklist: the round stage summary, the stage order box, the "depends on" link and the Group / Shown when lines are hidden (their values are kept). The Plan tab is unchanged.
- Registrations, Guests and Hosts: the action column has only Edit (pencil) and Delete. The Check-in column is gone from Registrations (use the Reception desk). Choosing "rejected" in the Status drop-down sends the polite rejection email, like the old cross button did.
- Documents: one line per guest. Upload for them (type, file, Agreed, Upload) is a single row; each document type has its own column with a View link; the last column is a tick that marks the guest's documents as checked.

## Update 18 (patch 16)
- Plan and Checklist rows: "Depends on" is a text box and the due date is a visible "Due" date box (no bare link/calendar symbols). Group and "Shown when" are hidden on the Plan too (their values are kept).
- Registrations, Guests and Hosts: rows are read-only until you press Edit (pencil); the same button then becomes Save (Esc cancels). Phone and email are fully visible. The Type and "Reason if not attended" columns are hidden (values kept). Registrations has stat cards like the Guests page; Hosts adds Companies.
- Documents: one Document drop-down per guest (uploaded kinds are marked), then the View link, the upload row, and a Checked checkbox that saves as soon as it is ticked.

## Update 19 (patch 17)
- New event: the "Start from" template picker is gone, and so are the Saved templates list and the Save as a template cards (Setup and Plan). Use "Duplicate this event" on the Details tab instead.
- Budget and quotes: stat cards (Quotes, Vendors, Expired, In use, Together), rows read-only until the pencil is pressed (then Save), Edit/Delete only in the actions column. The same Edit button is on the event Budget tab's tables. New "Cab vendors" tab (Cab, Airport transfer, Tempo traveller, Bus).
- Details tab: Duplicate and Delete cards share one row. Setup: Type of event and "What type of event is it?" share one row.

## Update 20 (patch 18)
- Every editable table row now uses the Edit pencil (read-only until pressed, then Save): Cab, Feedback, Hotel, Contacts, Itinerary, Setup (landing links, Others), Polls and Travel. Fixes tables where the old icon only refreshed the page.
- Plan: the "Depends on" box is now called "Dependency".
- Guest travel is split into Cabs, Flights and Hotels (own table and add form each). Cabs have optional driver name, phone and vehicle number, plus pick-up and drop places. Guests see each booking as a card inside their itinerary (migration 014).
- QR check-in: each guest and host has a signed pass (lib/qrpass.js; nothing extra is stored). Guests see their QR in the portal, admins print passes from Guests/Hosts > Check-in passes, and the Reception desk has a "Scan a QR pass" card (camera, or handheld scanner / typed code). Scanning marks the person arrived; scanning twice never undoes it. Camera scanning uses the browser's own QR reader (Chrome on Android, Mac); drop jsQR as public/vendor/jsQR.js to enable it elsewhere.

## Update 21 (patch 19)
- Edit pop-up: the pencil on any table row opens a window with that row's details; Save writes them to the table, Cancel or Esc closes it. (Fixed: Save now works, the title shows the person or item, and tick-boxes show their name.)
- Dates are compact: a short "Due date" / "From" / "Starts" label (or the chosen date like 12 Mar) with a calendar icon, instead of the long mm/dd/yyyy box. The Plan page stage row no longer overlaps. The same box is used in the Plan, Itinerary, Cab/Flight/Hotel bookings, Hotel and flight options, Cab quotes, Expenses and Budget quotes tables.
- Budget and quotes: the stat cards (Quotes, Vendors, Expired, In use, Together) are hidden; the summary line stays.
- Guests and hosts appear together (hosts marked "host") when you pick a person for a cab, flight or hotel booking, an Itinerary item, and in the Documents list. Hosts' bookings, itinerary items and documents are kept against the host; if they also have a login they see them in their portal.
- Registrations now have three statuses: pending, waitlisted, confirmed. Confirming a registration adds the person to Guests (as before). Older cancelled/rejected/attended rows keep their status.
- Cab, Flight and Hotel are now part of the Itinerary tab. One menu: Schedule, Cab, Flights, Hotels, Flight & hotel options, Cab list & quotes. In Setup the three separate modules are replaced by three switches: Cab, Flight, Hotel (events that had Guest tickets / Hotel and flights switched on get Flight and Hotel on).
- Plan and Checklist stage cards: the priority flag, stage due date and order box are hidden (their values are kept, so saving a stage changes nothing else). The Edit pop-up's tick box (Needs a cab) is aligned and readable.
- Database: migrations 015 (bookings, itinerary items and documents can belong to any guest or host) and 016 (the three switches) run by themselves when the app starts.


## Update 22 (patch 20)
- Budget (event): the column labels are now "Advance paid", "Remaining due" and "Total" (instead of Needed now / Needed later / Total). The amounts are the same.
- Documents (event): the "Agreed" column is hidden (the value is kept) and the "Checked" column is renamed "Pre-check-in done".
- Priority is hidden everywhere in the app: stage cards, the Add-a-stage form and the stage header. The stored priority values are unchanged.
- Itinerary is split into separate pages, each a plain read-only table with a pencil (Edit pop-up) and a bin on every row: Cab, Flight, Stay & hotel and Schedule (plus Flight & hotel options and Cab list & quotes as before). The text no longer overlaps.
- One "Add an entry" button on the Cab, Flight and Stay & hotel pages. It first asks what you are adding: tick Cab, Flight and/or Stay and hotel (one, two or all three). The next step shows one set of fields for each ticked kind, with the guest or host chosen once at the top; Save adds all of them together. "Add an item" on Schedule works the same way with one pop-up.
- Pop-ups now always cover the whole window and their fields always look like fields, also when opened from inside a table.
- No new database migration in this patch (015 and 016 from patch 19 still apply).

## Update 23 (patch 21)
- Itinerary menu: "Flight & hotel options" and "Cab list & quotes" are no longer in the menu. They open from the buttons on the Flight, Stay & hotel and Cab pages.
- Reception desk, edit the list during check-in: every row has a pencil to change the name, company, designation, type (guest or host) and arrival (expected, arrived, not attending), and "Add a walk-in" adds someone who is not on the list (optionally marked arrived at once). Only people with the new permission "Reception desk: edit the list during check-in" can do this: Super Admin, Owner, Admin, Event manager and the Reception desk role. Staff can still mark arrivals and scan passes but see no edit buttons, and the server refuses their edits. Roles & access shows the permission, so it can be given to other roles.
- QR check-in is unchanged: scanning a pass (camera or handheld scanner) checks the person in straight away and shows "Checked in" on the desk.
- Database: migration 017 gives the new permission to those roles when the app starts.

## Update 24 (patch 22)
- QR check-in is one pass at a time: the first pass read closes the camera and opens a pop-up with the person's name and "Checked in" (or why the pass was refused, or "already arrived"). Press Done, then Start camera for the next pass. Several passes in front of the camera no longer check in several people at once. The same pop-up appears for a handheld scanner or a typed code.
