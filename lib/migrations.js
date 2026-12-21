// Database migrations, applied in order on startup. Add new entries to the end; never edit one that has shipped.

export const migrations = [
  {
    name: '001_init',
    sql: `
create table organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  created_at timestamptz not null default now()
);

create table users (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  password_hash text,
  full_name text not null default '',
  phone text,
  company text,
  job_title text,
  status text not null default 'active' check (status in ('invited','active','imported','disabled')),
  source text not null default 'registration' check (source in ('registration','admin_created','legacy_import','seed')),
  must_change_password boolean not null default false,
  temp_credential_expires_at timestamptz,
  hubspot_contact_id text,
  last_login_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index users_email_key on users (lower(email));

create table roles (
  id uuid primary key default gen_random_uuid(),
  key text not null unique,
  name text not null,
  scope text not null check (scope in ('organisation','event')),
  description text not null default ''
);

create table role_permissions (
  role_id uuid not null references roles(id) on delete cascade,
  permission text not null,
  primary key (role_id, permission)
);

create table events (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id),
  slug text not null,
  title text not null,
  description text not null default '',
  venue text not null default '',
  timezone text not null default 'Asia/Kolkata',
  starts_at timestamptz,
  ends_at timestamptz,
  status text not null default 'draft' check (status in ('draft','open','closed','archived')),
  guest_list_visibility text not null default 'names' check (guest_list_visibility in ('hidden','names','names_company')),
  created_at timestamptz not null default now(),
  unique (org_id, slug)
);

create table memberships (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  role_id uuid not null references roles(id) on delete cascade,
  org_id uuid not null references organizations(id) on delete cascade,
  event_id uuid references events(id) on delete cascade,
  granted_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now()
);
create unique index memberships_unique on memberships (user_id, role_id, org_id, coalesce(event_id, '00000000-0000-0000-0000-000000000000'::uuid));
create index memberships_user_idx on memberships (user_id);

create table event_sessions (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events(id) on delete cascade,
  title text not null,
  speaker text not null default '',
  starts_at timestamptz,
  ends_at timestamptz,
  position int not null default 0
);
create index event_sessions_event_idx on event_sessions (event_id);

create table event_contacts (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events(id) on delete cascade,
  name text not null,
  role_title text not null default '',
  phone text not null default '',
  email text not null default '',
  position int not null default 0
);
create index event_contacts_event_idx on event_contacts (event_id);

create table registrations (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  status text not null default 'confirmed' check (status in ('pending','confirmed','waitlisted','cancelled','attended')),
  source text not null default 'registration',
  created_at timestamptz not null default now(),
  unique (event_id, user_id)
);
create index registrations_event_idx on registrations (event_id, status);
create index registrations_user_idx on registrations (user_id);

create table guests (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events(id) on delete cascade,
  full_name text not null,
  company text not null default '',
  email text not null default '',
  status text not null default 'invited' check (status in ('invited','confirmed','attended')),
  created_at timestamptz not null default now()
);
create index guests_event_idx on guests (event_id);

create table polls (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events(id) on delete cascade,
  question text not null,
  status text not null default 'draft' check (status in ('draft','open','closed')),
  created_at timestamptz not null default now()
);
create index polls_event_idx on polls (event_id);

create table poll_options (
  id uuid primary key default gen_random_uuid(),
  poll_id uuid not null references polls(id) on delete cascade,
  label text not null,
  position int not null default 0
);

create table poll_votes (
  id uuid primary key default gen_random_uuid(),
  poll_id uuid not null references polls(id) on delete cascade,
  option_id uuid not null references poll_options(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (poll_id, user_id)
);
create index poll_votes_option_idx on poll_votes (option_id);

create table feedback_forms (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null unique references events(id) on delete cascade,
  title text not null default 'Event feedback',
  status text not null default 'draft' check (status in ('draft','open','closed')),
  anonymous boolean not null default false
);

create table feedback_questions (
  id uuid primary key default gen_random_uuid(),
  form_id uuid not null references feedback_forms(id) on delete cascade,
  prompt text not null,
  kind text not null check (kind in ('rating','text')),
  position int not null default 0
);

create table feedback_responses (
  id uuid primary key default gen_random_uuid(),
  form_id uuid not null references feedback_forms(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (form_id, user_id)
);

create table feedback_answers (
  id uuid primary key default gen_random_uuid(),
  response_id uuid not null references feedback_responses(id) on delete cascade,
  question_id uuid not null references feedback_questions(id) on delete cascade,
  rating int check (rating between 1 and 5),
  text_value text
);

create table email_templates (
  key text primary key,
  description text not null default '',
  subject text not null,
  body text not null,
  updated_at timestamptz not null default now()
);

create table email_log (
  id uuid primary key default gen_random_uuid(),
  to_email text not null,
  subject text not null,
  body text not null,
  template_key text,
  status text not null default 'logged',
  error text,
  created_at timestamptz not null default now()
);
create index email_log_created_idx on email_log (created_at desc);

create table audit_log (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references users(id) on delete set null,
  action text not null,
  entity text not null default '',
  entity_id text not null default '',
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index audit_log_created_idx on audit_log (created_at desc);

-- Views: each screen reads the data its role may see.

create view v_attendee_portal as
select r.id as registration_id, r.user_id, r.status as registration_status, r.created_at as registered_at,
       e.id as event_id, e.slug, e.title, e.description, e.venue, e.timezone, e.starts_at, e.ends_at,
       e.status as event_status, e.guest_list_visibility
from registrations r
join events e on e.id = r.event_id;

create view v_guest_list as
select e.id as event_id, g.id as guest_id, g.full_name as name,
       case when e.guest_list_visibility = 'names_company' then g.company end as company,
       g.status, 'guest'::text as kind
from guests g
join events e on e.id = g.event_id
where e.guest_list_visibility <> 'hidden'
union all
select r.event_id, r.id, u.full_name,
       case when e.guest_list_visibility = 'names_company' then u.company end,
       r.status, 'attendee'::text
from registrations r
join users u on u.id = r.user_id
join events e on e.id = r.event_id
where e.guest_list_visibility <> 'hidden'
  and r.status in ('confirmed','attended')
  and not exists (select 1 from guests g2 where g2.event_id = r.event_id and g2.email <> '' and lower(g2.email) = lower(u.email));

create view v_poll_results as
select p.id as poll_id, p.event_id, o.id as option_id, o.label, o.position, count(v.id)::int as votes
from polls p
join poll_options o on o.poll_id = p.id
left join poll_votes v on v.option_id = o.id
group by p.id, p.event_id, o.id, o.label, o.position;

create view v_event_dashboard as
select e.id as event_id, e.slug, e.title, e.status, e.starts_at,
  (select count(*) from registrations r where r.event_id = e.id and r.status <> 'cancelled')::int as registrations,
  (select count(*) from registrations r where r.event_id = e.id and r.status = 'confirmed')::int as confirmed,
  (select count(*) from registrations r where r.event_id = e.id and r.status = 'attended')::int as attended,
  (select count(*) from guests g where g.event_id = e.id)::int as guests,
  (select count(*) from poll_votes pv join polls p on p.id = pv.poll_id where p.event_id = e.id)::int as votes,
  (select count(*) from feedback_responses fr join feedback_forms ff on ff.id = fr.form_id where ff.event_id = e.id)::int as feedback_responses
from events e;
`,
  },
  {
    name: '002_dashboard',
    sql: `
alter table events add column capacity int;
alter table registrations add column checked_in_at timestamptz;

create or replace view v_event_dashboard as
select e.id as event_id, e.slug, e.title, e.status, e.starts_at,
  (select count(*) from registrations r where r.event_id = e.id and r.status <> 'cancelled')::int as registrations,
  (select count(*) from registrations r where r.event_id = e.id and r.status = 'confirmed')::int as confirmed,
  (select count(*) from registrations r where r.event_id = e.id and r.status = 'attended')::int as attended,
  (select count(*) from guests g where g.event_id = e.id)::int as guests,
  (select count(*) from poll_votes pv join polls p on p.id = pv.poll_id where p.event_id = e.id)::int as votes,
  (select count(*) from feedback_responses fr join feedback_forms ff on ff.id = fr.form_id where ff.event_id = e.id)::int as feedback_responses,
  (select count(*) from registrations r where r.event_id = e.id and r.status = 'waitlisted')::int as waitlisted,
  e.capacity,
  (select count(*) from polls p where p.event_id = e.id and p.status = 'open')::int as open_polls
from events e;

-- Registrations per event per day (for the overview chart).
create view v_registrations_daily as
select r.event_id, (r.created_at at time zone 'Asia/Kolkata')::date as day, count(*)::int as n
from registrations r
where r.status <> 'cancelled'
group by r.event_id, (r.created_at at time zone 'Asia/Kolkata')::date;

-- Average rating and answer count per feedback question.
create view v_feedback_summary as
select f.event_id, q.id as question_id, q.prompt, q.kind, q.position,
       count(a.id)::int as answers, round(avg(a.rating)::numeric, 2) as avg_rating
from feedback_forms f
join feedback_questions q on q.form_id = f.id
left join feedback_answers a on a.question_id = q.id
group by f.event_id, q.id, q.prompt, q.kind, q.position;
`,
  },
  {
    name: '003_plan',
    sql: `
-- Event plan: stages (Plan, Promote, Run, Wrap up...) and the tasks inside each stage.
create table event_stages (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events(id) on delete cascade,
  name text not null,
  description text not null default '',
  due_on date,
  position int not null default 0,
  created_at timestamptz not null default now()
);
create index event_stages_event on event_stages(event_id, position);

create table event_tasks (
  id uuid primary key default gen_random_uuid(),
  stage_id uuid not null references event_stages(id) on delete cascade,
  event_id uuid not null references events(id) on delete cascade,
  title text not null,
  assignee_id uuid references users(id) on delete set null,
  due_on date,
  done boolean not null default false,
  done_at timestamptz,
  position int not null default 0,
  created_at timestamptz not null default now()
);
create index event_tasks_stage on event_tasks(stage_id, position);

create view v_event_plan as
select e.id as event_id,
  (select count(*) from event_stages s where s.event_id = e.id)::int as stages,
  (select count(*) from event_tasks t where t.event_id = e.id)::int as tasks,
  (select count(*) from event_tasks t where t.event_id = e.id and t.done)::int as done_tasks
from events e;

-- Admins can now manage users (edit, set passwords, activate or deactivate) and plan events.
-- Only owners keep role management. These rows are skipped on a brand new database (no roles yet).
insert into role_permissions (role_id, permission)
select r.id, p from roles r, unnest(array['user.manage','plan.manage']) as p where r.key = 'admin'
on conflict do nothing;
insert into role_permissions (role_id, permission)
select r.id, p from roles r, unnest(array['role.manage','plan.manage']) as p where r.key = 'owner'
on conflict do nothing;
`,
  },
  {
    name: '004_import_email',
    sql: `
-- A record of every spreadsheet import, so you can see what happened to each row.
create table import_runs (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events(id) on delete cascade,
  kind text not null check (kind in ('registrations','guests')),
  filename text not null default '',
  summary jsonb not null default '{}'::jsonb,
  created_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index import_runs_event on import_runs(event_id, created_at desc);

-- Admins and owners may send emails. Skipped on a brand new database (no roles yet).
insert into role_permissions (role_id, permission)
select r.id, 'email.send' from roles r where r.key in ('admin','owner')
on conflict do nothing;
`,
  },
  {
    name: '005_event_platform',
    sql: `
-- Registration approval: a rejected status and a record of who decided and when.
alter table registrations drop constraint registrations_status_check;
alter table registrations add constraint registrations_status_check
  check (status in ('pending','confirmed','waitlisted','cancelled','attended','rejected'));
alter table registrations add column decided_by uuid references users(id) on delete set null;
alter table registrations add column decided_at timestamptz;

alter table events add column kind text not null default 'mice' check (kind in ('evening','mice'));
alter table events add column approval_required boolean not null default false;
alter table events add column google_review_url text not null default '';
alter table events add column sync_key text;
create unique index events_sync_key on events (sync_key) where sync_key is not null;

-- Guest groups: a team of four looks after about twenty-five guests each.
create table event_groups (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events(id) on delete cascade,
  name text not null,
  position int not null default 0,
  created_at timestamptz not null default now()
);
create index event_groups_event on event_groups (event_id, position);
alter table registrations add column group_id uuid references event_groups(id) on delete set null;

-- Support contacts: per group, WhatsApp, escalation.
alter table event_contacts add column whatsapp text not null default '';
alter table event_contacts add column is_escalation boolean not null default false;
alter table event_contacts add column group_id uuid references event_groups(id) on delete set null;

-- Per-event feature switches, landing pages and "Others" extras.
create table event_features (
  event_id uuid not null references events(id) on delete cascade,
  feature_key text not null,
  enabled boolean not null,
  primary key (event_id, feature_key)
);
create table event_landing_links (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events(id) on delete cascade,
  url text not null,
  label text not null default '',
  source text not null default '',
  position int not null default 0,
  created_at timestamptz not null default now()
);
create index event_landing_links_event on event_landing_links (event_id, position);
create table event_extras (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events(id) on delete cascade,
  user_id uuid references users(id) on delete cascade,
  title text not null,
  details text not null default '',
  position int not null default 0,
  created_at timestamptz not null default now()
);
create index event_extras_event on event_extras (event_id);

-- Itinerary: for everyone, for a group, or for one guest.
create table itinerary_items (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events(id) on delete cascade,
  user_id uuid references users(id) on delete cascade,
  group_id uuid references event_groups(id) on delete cascade,
  type text not null default 'other' check (type in ('session','flight','pickup','transfer','hotel','meal','other')),
  title text not null,
  starts_at timestamptz,
  ends_at timestamptz,
  location text not null default '',
  notes text not null default '',
  created_at timestamptz not null default now()
);
create index itinerary_items_event on itinerary_items (event_id, starts_at);

-- Flights and hotel stays per guest, typed in by the event manager.
create table travel_bookings (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  kind text not null check (kind in ('flight','hotel','other')),
  provider text not null default '',
  reference text not null default '',
  details text not null default '',
  starts_at timestamptz,
  ends_at timestamptz,
  status text not null default 'booked' check (status in ('booked','changed','delayed','cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index travel_bookings_event on travel_bookings (event_id, user_id);

-- ID documents for hotel pre-check-in. The file is stored encrypted, only reachable through a permission check,
-- and deleted automatically after delete_after.
create table guest_documents (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events(id) on delete cascade,
  registration_id uuid not null references registrations(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  doc_type text not null check (doc_type in ('aadhaar','pan','passport','other')),
  file_name text not null,
  mime text not null,
  size int not null,
  blob bytea not null,
  status text not null default 'uploaded' check (status in ('uploaded','verified','rejected')),
  note text not null default '',
  consented_at timestamptz not null,
  uploaded_at timestamptz not null default now(),
  delete_after timestamptz not null,
  reviewed_by uuid references users(id) on delete set null,
  reviewed_at timestamptz,
  unique (registration_id, doc_type)
);
create index guest_documents_event on guest_documents (event_id, status);

-- Switches controlled by the Super Admin.
create table platform_settings (
  key text primary key,
  value text not null,
  updated_by uuid references users(id) on delete set null,
  updated_at timestamptz not null default now()
);

-- Emails can carry a calendar invite.
alter table email_log add column attachment_name text;
alter table email_log add column attachment_text text;

-- Existing roles get the new permissions. Skipped on a brand new database (no roles yet).
insert into role_permissions (role_id, permission)
select r.id, p from roles r,
  unnest(array['event.setup','itinerary.manage','travel.manage','registration.approve','document.review','report.view']) as p
where r.key in ('admin','owner')
on conflict do nothing;
insert into role_permissions (role_id, permission)
select r.id, 'document.review' from roles r where r.key = 'staff'
on conflict do nothing;
`,
  },
  {
    name: '006_people_database',
    sql: `
-- The app is now called Eventora: update the stored email templates on existing databases.
update email_templates set
  subject = replace(replace(replace(replace(subject, 'Eventora', 'Eventora'), 'Eventora account', 'Eventora account'), 'Eventora login', 'Eventora login'), 'new Eventora', 'new Eventora'),
  body = replace(replace(replace(replace(body, 'Eventora', 'Eventora'), 'Eventora account', 'Eventora account'), 'Eventora login', 'Eventora login'), 'new Eventora', 'new Eventora');

-- Guests can carry a phone number too.
alter table guests add column phone text not null default '';

-- People who asked not to receive promotions. Keyed by lower-case email so it covers registrations and guest lists.
create table contact_preferences (
  email text primary key,
  do_not_contact boolean not null default true,
  updated_by uuid references users(id) on delete set null,
  updated_at timestamptz not null default now()
);

insert into role_permissions (role_id, permission)
select r.id, p from roles r, unnest(array['database.view','database.export']) as p
where r.key in ('admin','owner')
on conflict do nothing;
`,
  },
  {
    name: '007_event_kind_other',
    sql: `
-- A third kind of event, "Others", with a short description of what it is.
alter table events drop constraint events_kind_check;
alter table events add constraint events_kind_check check (kind in ('evening','mice','other'));
alter table events add column kind_other text not null default '';
`,
  },
  {
    name: '008_event_format_templates',
    sql: `
-- How the event is held: in person, online or both. The online link is shown only to registered guests.
alter table events add column format text not null default 'offline' check (format in ('offline','online','hybrid'));
alter table events add column online_url text not null default '';

-- Saved event setups (type, format, features, plan...) to start new events from.
create table event_templates (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  name text not null,
  settings jsonb not null default '{}',
  created_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, name)
);
`,
  },
  {
    name: '009_tracker_checklist',
    sql: `
-- Tasks carry a status and who they depend on; stages carry a priority (1 is first).
alter table event_stages add column priority int not null default 2 check (priority between 1 and 4);
alter table event_tasks add column status text not null default 'pending' check (status in ('pending','initiated','in_progress','almost_done','done','not_required'));
alter table event_tasks add column depends_on text not null default '';
update event_tasks set status = 'done' where done;

-- The event-flow checklist: what to do before the event, on the day and after it.
create table event_checklist (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events(id) on delete cascade,
  phase text not null check (phase in ('pre','day','post')),
  section text not null default '',
  item text not null,
  owner text not null default '',
  done boolean not null default false,
  done_at timestamptz,
  position int not null default 0,
  created_at timestamptz not null default now()
);
create index event_checklist_event on event_checklist (event_id, phase, position);

-- Guest list columns from the manager's sheet, and a cab pickup list.
alter table guests drop constraint guests_status_check;
alter table guests add constraint guests_status_check check (status in ('invited','confirmed','attended','not_attended'));
alter table guests add column designation text not null default '';
alter table guests add column invited_by text not null default '';
alter table guests add column side text not null default 'guest' check (side in ('guest','host'));
alter table guests add column absence_reason text not null default '';
alter table guests add column needs_cab boolean not null default false;
alter table guests add column pickup_address text not null default '';
alter table guests add column drop_address text not null default '';
alter table guests add column cab_remarks text not null default '';
`,
  },
  {
    name: '010_checklist_status_registration_guests',
    sql: `
-- Checklist items get a status like plan tasks (pending, initiated, work in progress, almost done, done, not required).
alter table event_checklist add column status text not null default 'pending'
  check (status in ('pending','initiated','in_progress','almost_done','done','not_required'));
update event_checklist set status = 'done' where done;

-- A confirmed (or attended) registration also appears in the Guests tab. The link lets the two stay in step.
alter table guests add column registration_id uuid references registrations(id) on delete set null;
alter table guests add column from_registration boolean not null default false;
-- The agenda is a text box on the event (Details tab). Existing agenda sessions are copied into it, one line each.
alter table events add column agenda text not null default '';
update events e set agenda = coalesce((
  select string_agg(to_char(s.starts_at at time zone e.timezone, 'HH24:MI') || '  ' || s.title || case when btrim(s.speaker) <> '' then ' (' || btrim(s.speaker) || ')' else '' end, E'\n' order by s.position, s.starts_at)
    from event_sessions s where s.event_id = e.id), '');

insert into guests (event_id, full_name, company, email, phone, status, designation, side, registration_id, from_registration)
select r.event_id, coalesce(nullif(btrim(u.full_name), ''), u.email), coalesce(u.company, ''), u.email, coalesce(u.phone, ''), r.status, coalesce(u.job_title, ''), 'guest', r.id, true
  from registrations r join users u on u.id = r.user_id
 where r.status in ('confirmed', 'attended')
   and not exists (select 1 from guests g where g.event_id = r.event_id and lower(btrim(g.email)) = lower(u.email));
`,
  },
  {
    name: '011_rate_limits_indexes',
    sql: `
-- Login, registration and sync attempts are counted here (not in server memory), so limits hold on Vercel.
create table rate_limits (
  key text not null,
  at timestamptz not null default now()
);
create index rate_limits_key_at on rate_limits (key, at desc);

-- A few lookups the app does on every page.
create index if not exists event_tasks_event on event_tasks (event_id);
create index if not exists events_status_start on events (status, starts_at);
create index if not exists guests_event_email on guests (event_id, lower(email));
create index if not exists event_checklist_event_done on event_checklist (event_id, done);
`,
  },
  {
    name: '012_plan_merge_travel_budget',
    sql: `
-- The Plan now holds what the event-day checklist held. Tasks get a group label, a free-text "managed by" and an
-- optional module tag (a task tagged with a module is hidden while that module is switched off for the event).
alter table event_stages add column source text not null default '';
alter table event_tasks add column grp text not null default '';
alter table event_tasks add column owner text not null default '';
alter table event_tasks add column module text not null default '';
alter table event_tasks add column legacy_checklist_id uuid;

-- Checklist phases become stages (only for events that had items). The old table is kept untouched, so this can be undone.
insert into event_stages (event_id, name, description, position, priority, source)
select c.event_id, v.name, v.descr, (select coalesce(max(s.position), 0) from event_stages s where s.event_id = c.event_id) + v.ord, 2, 'checklist_' || c.phase
  from (select distinct event_id, phase from event_checklist) c
  join (values ('pre', 'Before the event', 'What to do before the event.', 1),
               ('day', 'Event day', 'What to bring, set up and collect on the day.', 2),
               ('post', 'After the event', 'What to do once the event is over.', 3)) v(phase, name, descr, ord) on v.phase = c.phase;

insert into event_tasks (stage_id, event_id, title, done, done_at, position, status, grp, owner, legacy_checklist_id)
select s.id, c.event_id, c.item, c.done, c.done_at, c.position, c.status, c.section, c.owner, c.id
  from event_checklist c
  join event_stages s on s.event_id = c.event_id and s.source = 'checklist_' || c.phase;

-- Modules: the checklist module is gone; hotel and flights, cab and budget are new.
delete from event_features where feature_key = 'checklist';

-- Tasks hidden by a switched-off module do not count in the progress numbers. (Modules that are on unless switched off: itinerary, guest_list, support, feedback, polls, budget.)
create or replace view v_event_plan as
select e.id as event_id,
  (select count(*) from event_stages s where s.event_id = e.id)::int as stages,
  (select count(*) from event_tasks t where t.event_id = e.id and (t.module = '' or coalesce((select f.enabled from event_features f where f.event_id = e.id and f.feature_key = t.module), t.module = any(array['itinerary','guest_list','support','feedback','polls','budget']))))::int as tasks,
  (select count(*) from event_tasks t where t.event_id = e.id and t.done and (t.module = '' or coalesce((select f.enabled from event_features f where f.event_id = e.id and f.feature_key = t.module), t.module = any(array['itinerary','guest_list','support','feedback','polls','budget']))))::int as done_tasks
from events e;

-- Hotel and flight options to compare, one of which is picked.
create table travel_options (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events(id) on delete cascade,
  kind text not null check (kind in ('flight','hotel')),
  leg text not null default '',
  name text not null,
  on_date date,
  dep_time text not null default '',
  arr_time text not null default '',
  distance text not null default '',
  price numeric(12,2),
  notes text not null default '',
  chosen boolean not null default false,
  position int not null default 0,
  created_at timestamptz not null default now()
);
create index travel_options_event on travel_options (event_id, kind, position);

-- What each cab vendor quoted. A vendor with a login can add their own quote.
create table cab_quotes (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events(id) on delete cascade,
  vendor_user_id uuid references users(id) on delete set null,
  company text not null default '',
  contact_name text not null default '',
  contact_phone text not null default '',
  cab_type text not null default '',
  hours numeric(8,2),
  km numeric(10,2),
  availability text not null default '',
  price numeric(12,2),
  extra_hour_price numeric(12,2),
  extra_km_price numeric(12,2),
  toll_parking numeric(12,2),
  night_charge numeric(12,2),
  book_before date,
  remarks text not null default '',
  chosen boolean not null default false,
  created_at timestamptz not null default now()
);
create index cab_quotes_event on cab_quotes (event_id, created_at);

-- Budget: what we expect to spend (with the money needed now and later), and what was actually spent.
alter table events add column budget_total numeric(14,2) not null default 0;
create table budget_lines (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events(id) on delete cascade,
  item text not null,
  immediate numeric(14,2) not null default 0,
  later numeric(14,2) not null default 0,
  payment_mode text not null default '',
  position int not null default 0,
  created_at timestamptz not null default now()
);
create index budget_lines_event on budget_lines (event_id, position);
create table budget_expenses (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events(id) on delete cascade,
  spent_on date,
  category text not null default '',
  sub_category text not null default '',
  amount numeric(14,2) not null default 0,
  gst_input numeric(14,2) not null default 0,
  payment_mode text not null default '',
  paid_by text not null default '',
  repaid numeric(14,2) not null default 0,
  tds numeric(14,2) not null default 0,
  cc_spend boolean not null default false,
  invoice_added boolean not null default false,
  note text not null default '',
  created_at timestamptz not null default now()
);
create index budget_expenses_event on budget_expenses (event_id, spent_on);

-- Existing roles get the new budget permissions. Skipped on a brand new database (no roles yet).
insert into role_permissions (role_id, permission)
select r.id, p from roles r, unnest(array['budget.view','budget.manage']) as p
where r.key in ('admin','owner','super_admin')
on conflict do nothing;
`,
  },
  {
    name: '013_checklist_tab_reception_quotes',
    sql: `
-- Plan and Checklist are two tabs again, each switched on or off in Setup. Both read the same stages and tasks:
-- stages whose source starts with 'checklist' belong to the Checklist tab, all others to the Plan tab.
-- Switched-off tabs (and switched-off modules) do not count in the progress numbers. On unless switched off: plan, checklist, itinerary, guest_list, support, feedback, polls, budget.
create or replace view v_event_plan as
select e.id as event_id,
  (select count(*) from event_stages s where s.event_id = e.id
     and coalesce((select f.enabled from event_features f where f.event_id = e.id and f.feature_key = case when s.source like 'checklist%' then 'checklist' else 'plan' end), true))::int as stages,
  (select count(*) from event_tasks t join event_stages s on s.id = t.stage_id
    where t.event_id = e.id
      and coalesce((select f.enabled from event_features f where f.event_id = e.id and f.feature_key = case when s.source like 'checklist%' then 'checklist' else 'plan' end), true)
      and (t.module = '' or coalesce((select f.enabled from event_features f where f.event_id = e.id and f.feature_key = t.module), t.module = any(array['itinerary','guest_list','support','feedback','polls','budget']))))::int as tasks,
  (select count(*) from event_tasks t join event_stages s on s.id = t.stage_id
    where t.event_id = e.id and t.done
      and coalesce((select f.enabled from event_features f where f.event_id = e.id and f.feature_key = case when s.source like 'checklist%' then 'checklist' else 'plan' end), true)
      and (t.module = '' or coalesce((select f.enabled from event_features f where f.event_id = e.id and f.feature_key = t.module), t.module = any(array['itinerary','guest_list','support','feedback','polls','budget']))))::int as done_tasks
from events e;

-- The vendor quotes library (Budget and quotes in the sidebar). Any quote can be added to an event's estimate.
create table vendor_quotes (
  id uuid primary key default gen_random_uuid(),
  vendor text not null,
  category text not null default '',
  description text not null default '',
  amount numeric(14,2) not null default 0,
  unit text not null default '',
  valid_until date,
  contact_name text not null default '',
  contact_phone text not null default '',
  notes text not null default '',
  created_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index vendor_quotes_cat on vendor_quotes (category, vendor);
alter table budget_lines add column quote_id uuid references vendor_quotes(id) on delete set null;

-- Richer hotel and flight options: flight number and arrival day for flights; check-in, check-out, room and contact for hotels.
alter table travel_options add column flight_no text not null default '';
alter table travel_options add column arr_on date;
alter table travel_options add column check_in date;
alter table travel_options add column check_out date;
alter table travel_options add column room_type text not null default '';
alter table travel_options add column rooms int;
alter table travel_options add column address text not null default '';
alter table travel_options add column contact text not null default '';
-- A guest's booking remembers the option it was filled from.
alter table travel_bookings add column option_id uuid references travel_options(id) on delete set null;

-- Existing roles get the new reception permission (the Reception desk role itself is created at start-up). Skipped on a brand new database.
insert into role_permissions (role_id, permission)
select r.id, 'reception.desk' from roles r
where r.key in ('admin','owner','super_admin','event_manager','staff')
on conflict do nothing;
`,
  },
  {
    name: '014_cab_bookings',
    sql: `
-- Cab bookings next to flights and hotels, with optional driver details.
alter table travel_bookings drop constraint if exists travel_bookings_kind_check;
alter table travel_bookings add constraint travel_bookings_kind_check check (kind in ('flight','hotel','cab','other'));
alter table travel_bookings add column from_place text not null default '';
alter table travel_bookings add column to_place text not null default '';
alter table travel_bookings add column driver_name text not null default '';
alter table travel_bookings add column driver_phone text not null default '';
alter table travel_bookings add column vehicle_no text not null default '';
`,
  },
  {
    name: '015_guests_and_hosts_together',
    sql: `
-- Bookings, itinerary items and ID documents can belong to any person on the Guests or Hosts list, not only to someone with a login.
alter table travel_bookings alter column user_id drop not null;
alter table travel_bookings add column guest_id uuid references guests(id) on delete cascade;
update travel_bookings b set guest_id = (select g.id from guests g join users u on lower(btrim(g.email)) = lower(u.email) where u.id = b.user_id and g.event_id = b.event_id order by g.created_at limit 1) where b.user_id is not null;
create index travel_bookings_guest on travel_bookings (guest_id);

alter table itinerary_items add column guest_id uuid references guests(id) on delete cascade;
update itinerary_items i set guest_id = (select g.id from guests g join users u on lower(btrim(g.email)) = lower(u.email) where u.id = i.user_id and g.event_id = i.event_id order by g.created_at limit 1) where i.user_id is not null;
create index itinerary_items_guest on itinerary_items (guest_id);

alter table guest_documents alter column registration_id drop not null;
alter table guest_documents alter column user_id drop not null;
alter table guest_documents add column guest_id uuid references guests(id) on delete cascade;
update guest_documents d set guest_id = (select g.id from guests g where g.registration_id = d.registration_id and g.event_id = d.event_id limit 1);
update guest_documents d set guest_id = (select g.id from guests g join users u on lower(btrim(g.email)) = lower(u.email) where u.id = d.user_id and g.event_id = d.event_id order by g.created_at limit 1) where d.guest_id is null;
create unique index guest_documents_guest_type on guest_documents (guest_id, doc_type);
`,
  },
  {
    name: '016_cab_flight_hotel_toggles',
    sql: `
-- Cab, Flight and Hotel are three switches inside the Itinerary. An event that had the older Guest tickets and stay / Hotel and flight options on keeps both flights and hotels.
insert into event_features (event_id, feature_key, enabled)
select f.event_id, k.key, true from event_features f cross join (values ('flight'), ('hotel')) as k(key)
 where f.feature_key in ('travel', 'hotel_flight') and f.enabled
on conflict (event_id, feature_key) do nothing;
`,
  },
  {
    name: '017_reception_edit',
    sql: `
-- Super Admin, Owner, Admin, Event manager and the Reception desk role may edit the guest and host list at the desk. Staff may only mark arrivals.
insert into role_permissions (role_id, permission)
select r.id, 'reception.edit' from roles r
where r.key in ('admin','owner','super_admin','event_manager','reception')
on conflict do nothing;
`,
  },
  {
    name: '018_eventora_kinds_meals_stalls',
    sql: `
-- Eventora: two more kinds of event (Exhibition, Large gathering), plus the Meals and Stalls modules.
-- 'evening' is the Evening cocktail dinner and 'mice' is the Offsite; their keys stay the same.
alter table events drop constraint events_kind_check;
alter table events add constraint events_kind_check check (kind in ('evening','mice','exhibition','gathering','other'));

create table event_meals (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events(id) on delete cascade,
  day_no int not null default 1 check (day_no between 1 and 60),
  meal text not null default 'Lunch',
  starts_at timestamptz,
  place text not null default '',
  menu text not null default '',
  dietary text not null default '',
  expected int check (expected is null or expected >= 0),
  position int not null default 0,
  created_at timestamptz not null default now()
);
create index event_meals_event on event_meals (event_id, day_no, position);

create table event_stalls (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events(id) on delete cascade,
  stall_no text not null default '',
  exhibitor text not null default '',
  contact_name text not null default '',
  phone text not null default '',
  email text not null default '',
  size text not null default '',
  zone text not null default '',
  status text not null default 'available' check (status in ('available','booked','confirmed','setup_done')),
  notes text not null default '',
  position int not null default 0,
  created_at timestamptz not null default now()
);
create index event_stalls_event on event_stalls (event_id, position);
`,
  },
  {
    name: '019_eventora_four_roles',
    sql: `
-- Eventora shows four roles: Super Admin, Admin, Reception and Guest. The attendee role is now called Guest.
-- (The Photographer role is kept in the background for later.)
update roles set name = 'Guest', description = 'A guest of the event. Sees their own registration, itinerary, meals and QR pass, votes in polls and gives feedback.' where key = 'attendee';
update roles set description = 'The client''s event team. Plans and runs events, manages guests and their passwords, and sends emails.' where key = 'admin';
`,
  },
  {
    name: '020_eventora_guest_access',
    sql: `
-- A confirmed guest gets a login that works until 15 days after the event. access_until holds that date.
-- board_password_enc keeps the password the guest was given (encrypted) so the printable guest board can show it
-- until the guest chooses their own password.
alter table users add column if not exists access_until timestamptz;
alter table users add column if not exists board_password_enc text;
`,
  },
  {
    name: '021_eventora_two_documents',
    sql: `
-- Each guest uploads two documents: Document 1 (identity verification) and Document 2 (address verification).
-- "kind" says which paper was uploaded for the slot (Aadhaar, Passport, Utility bill...).
alter table guest_documents drop constraint if exists guest_documents_doc_type_check;
alter table guest_documents add constraint guest_documents_doc_type_check check (doc_type in ('identity_proof','address_proof','aadhaar','pan','passport','other'));
alter table guest_documents add column if not exists kind text not null default '';
-- Files uploaded before this change move into the two slots: the oldest becomes Document 1, the next Document 2.
with ranked as (
  select id, doc_type, row_number() over (partition by coalesce(guest_id::text, registration_id::text) order by uploaded_at) as rn
    from guest_documents where doc_type in ('aadhaar','pan','passport','other')
)
update guest_documents d set
  kind = case r.doc_type when 'aadhaar' then 'Aadhaar' when 'pan' then 'PAN' when 'passport' then 'Passport' else 'Other ID' end,
  doc_type = case r.rn when 1 then 'identity_proof' else 'address_proof' end
  from ranked r where d.id = r.id and r.rn <= 2;
`,
  },
  {
    name: '022_eventora_photographer_intern',
    sql: `
-- Photographer is now offered as a role (an Intern role is added by the seed). Plain wording for the roles screen.
update roles set name = 'Photographer', description = 'Takes the photos at the events they are assigned to and uploads them for the guests to see.' where key = 'photographer';
`,
  },
  {
    name: '023_eventora_cover_image',
    sql: `
-- A cover picture (a web link) shown at the top of the public event page. Empty means a designed gradient is used instead.
alter table events add column if not exists cover_url text not null default '';
`,
  },
  {
    name: '024_eventora_public_page_form_meals',
    sql: `
-- Reception is now called the Registration desk (the role key stays 'reception').
update roles set name = 'Registration desk' where key = 'reception';

-- A hero picture uploaded for the public event page. The page shows it through /e/<slug>/cover.
create table if not exists event_cover_images (
  event_id uuid primary key references events(id) on delete cascade,
  mime text not null,
  data bytea not null,
  width int,
  height int,
  updated_at timestamptz not null default now()
);

-- The registration form of each event: which questions are asked, in what order, and which are required.
-- Built-in questions (name, email, phone, company, job title, food preference, allergies) can be hidden or made optional; custom ones can be added.
create table if not exists event_form_fields (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events(id) on delete cascade,
  field_key text not null,
  builtin boolean not null default false,
  label text not null,
  kind text not null default 'text' check (kind in ('text','longtext','email','phone','number','date','choice','yesno')),
  options text not null default '',
  help text not null default '',
  required boolean not null default false,
  enabled boolean not null default true,
  position int not null default 0,
  created_at timestamptz not null default now(),
  unique (event_id, field_key)
);
create index if not exists event_form_fields_event on event_form_fields (event_id, position);

-- What the person answered on the registration form (the custom questions, food preference and allergies), with the question as it was worded then.
alter table registrations add column if not exists answers jsonb not null default '{}'::jsonb;

-- Food preference ('veg' or 'nonveg', blank when not told) and any allergy or food notes, kept on the guest.
alter table guests add column if not exists diet text not null default '';
alter table guests add column if not exists food_notes text not null default '';
`,
  },
  {
    name: '025_eventora_form_sections',
    sql: `
-- The registration form can have section headings (a title and a line of text that group the questions).
alter table event_form_fields drop constraint if exists event_form_fields_kind_check;
alter table event_form_fields add constraint event_form_fields_kind_check check (kind in ('text','longtext','email','phone','number','date','choice','yesno','section'));

-- Answers to the event's own registration questions, kept on the guest / host as well (copied from the registration, or typed in on the Guests and Hosts tabs).
alter table guests add column if not exists answers jsonb not null default '{}'::jsonb;
`,
  },
  {
    name: '026_eventora_meal_guest',
    sql: `
-- A meal can be for one guest or host (blank = the whole event).
alter table event_meals add column if not exists guest_id uuid references guests(id) on delete cascade;
create index if not exists event_meals_guest on event_meals (guest_id);
`,
  },
  {
    name: '027_eventora_form_width_accept',
    sql: `
-- How wide a question is on the registration form: 100, 50 or 25 percent of the row (blank = the usual width for that kind of question).
alter table event_form_fields add column if not exists width int;
alter table event_form_fields drop constraint if exists event_form_fields_width_check;
alter table event_form_fields add constraint event_form_fields_width_check check (width is null or width in (100,50,25));

-- Settings of the registration form itself: an acceptance tick box at the end (with its own text and an optional link) and the words on the Register button.
create table if not exists event_form_settings (
  event_id uuid primary key references events(id) on delete cascade,
  accept_on boolean not null default false,
  accept_text text not null default '',
  accept_url text not null default '',
  button_text text not null default ''
);
`,
  },
  {
    name: '028_eventora_guest_access_backfill',
    sql: `
-- Guests who registered before every registration got an end date: their login now stops 15 days after their latest dated event.
-- Accounts that also work for the team, and guests whose events have no date yet, are left as they are.
update users u set access_until = x.until
  from (
    select r.user_id, max(coalesce(e.ends_at, e.starts_at) + interval '15 days') as until
      from registrations r join events e on e.id = r.event_id
     where coalesce(e.ends_at, e.starts_at) is not null
     group by r.user_id
  ) x
 where u.id = x.user_id and u.access_until is null
   and not exists (select 1 from memberships m join roles ro on ro.id = m.role_id where m.user_id = u.id and ro.key <> 'attendee');
`,
  },
  {
    name: '029_eventora_event_media',
    sql: `
-- Photos and videos uploaded for an event (by the photographer). taken_at is when the picture was taken (from the photo's own date, or the file's date),
-- uploaded_at is when it was uploaded. The bytes live in 'data' on a hosted database, or in a file under ./data/media on localhost (storage = 'disk').
create table if not exists event_media (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events(id) on delete cascade,
  uploader_id uuid references users(id) on delete set null,
  kind text not null check (kind in ('photo','video')),
  file_name text not null,
  mime text not null,
  size_bytes bigint not null,
  taken_at timestamptz not null,
  taken_source text not null default 'upload',
  uploaded_at timestamptz not null default now(),
  width int,
  height int,
  storage text not null default 'db' check (storage in ('db','disk')),
  data bytea,
  thumb bytea
);
create index if not exists event_media_event_taken on event_media (event_id, taken_at desc);
create index if not exists event_media_event_uploaded on event_media (event_id, uploaded_at desc);
`,
  },
  {
    name: '030_eventora_admin_photo_wall',
    sql: `
-- The Photo wall now has a tab for the admin team: Admin and Event manager may upload photos and videos for any event (Super Admin and Owner already could).
insert into role_permissions (role_id, permission)
select r.id, 'photo.upload' from roles r
where r.key in ('admin','event_manager','owner','super_admin')
on conflict do nothing;
`,
  },
  {
    name: '031_eventora_media_module',
    sql: `
-- The Pictures and videos module now decides which events the Photo wall offers. Events that already hold uploads keep it switched on, so nothing disappears.
insert into event_features (event_id, feature_key, enabled)
select distinct event_id, 'media', true from event_media
on conflict (event_id, feature_key) do update set enabled = true;
`,
  },
  {
    name: '032_eventora_admin_roles_audit',
    sql: `
-- The Admin is the client's person who runs the events. They now open Roles & access (to set what the Photographer, Registration desk and the other team roles can do)
-- and the Audit log (to see who changed what). Super Admin stays the developer's role, and platform settings are still Super Admin only.
insert into role_permissions (role_id, permission)
select r.id, p.permission from roles r cross join (values ('role.manage'), ('audit.view')) as p(permission)
where r.key = 'admin'
on conflict do nothing;
`,
  },
  {
    name: '033_eventora_desk_id_check',
    sql: `
-- Registration desk: after a QR scan the ID picture of the guest opens so the desk can match the face with the person in front of them.
-- The desk, the Intern (who also works the desk) and the admin team get the new permission. Photographer and the other roles do not.
insert into role_permissions (role_id, permission)
select r.id, 'reception.id_check' from roles r
where r.key in ('reception','intern','admin','event_manager','owner','super_admin')
on conflict do nothing;
`,
  },
  {
    name: '034_eventora_clients',
    sql: `
-- Clients. Each client is a separate customer of the platform: it has its own admins, team and events, and nobody can see another client's data.
-- Only a Super Admin (or an owner) creates clients and assigns admins to them. An Admin works inside the client(s) they were assigned to.
create table if not exists clients (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  name text not null,
  slug text not null,
  contact_name text not null default '',
  contact_email text not null default '',
  notes text not null default '',
  status text not null default 'active' check (status in ('active','archived')),
  is_default boolean not null default false,
  created_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (org_id, slug)
);
create unique index if not exists clients_one_default on clients (is_default) where is_default;

-- Who works for which client: the admins a Super Admin assigns, and every team member those admins create.
create table if not exists client_members (
  client_id uuid not null references clients(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  added_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (client_id, user_id)
);
create index if not exists client_members_user_idx on client_members (user_id);

alter table events add column if not exists client_id uuid references clients(id);
alter table event_templates add column if not exists client_id uuid references clients(id) on delete cascade;
alter table email_log add column if not exists client_id uuid references clients(id) on delete set null;
-- A template name only has to be unique inside one client (templates with no client are shared by all).
alter table event_templates drop constraint if exists event_templates_org_id_name_key;
create unique index if not exists event_templates_scope_name on event_templates (org_id, coalesce(client_id, '00000000-0000-0000-0000-000000000000'::uuid), name);

-- Everything that exists today belongs to one Default client, so nothing changes for the people already using the app.
-- (A brand new database has no organisation yet; the first start creates the Default client then.)
insert into clients (org_id, name, slug, is_default)
select id, 'Default client', 'default', true from organizations order by created_at limit 1
on conflict do nothing;

update events set client_id = (select id from clients where is_default) where client_id is null;
update event_templates set client_id = (select id from clients where is_default) where client_id is null and created_by is not null;
update email_log set client_id = (select id from clients where is_default) where client_id is null;

-- Team members (every role except Super Admin, Owner and Guest) join the Default client.
insert into client_members (client_id, user_id)
select distinct (select id from clients where is_default), m.user_id
from memberships m join roles r on r.id = m.role_id
where r.key not in ('super_admin','owner','attendee') and exists (select 1 from clients where is_default)
on conflict do nothing;

alter table events alter column client_id set not null;
create index if not exists events_client_idx on events (client_id);

-- An event always belongs to a client. Anything that creates an event without naming one (an import, an older script) lands in the Default client.
create or replace function events_default_client() returns trigger language plpgsql as $fn$
begin
  if new.client_id is null then
    select id into new.client_id from clients where is_default limit 1;
  end if;
  return new;
end
$fn$;
drop trigger if exists events_default_client on events;
create trigger events_default_client before insert on events for each row execute function events_default_client();

-- Roles and email wording are shared by every client, so only the Super Admin changes them now (an Admin of one client must not change another client's team roles or emails).
delete from role_permissions
where permission in ('role.manage', 'email.template') and role_id in (select id from roles where key = 'admin');
`,
  },
  {
    name: '035_eventora_email_event',
    sql: `
-- An email about an event remembers which event, so when the Super Admin moves the event to another client its emails move with it.
alter table email_log add column if not exists event_id uuid references events(id) on delete set null;
create index if not exists email_log_event_idx on email_log (event_id) where event_id is not null;
`,
  },
  {
    name: '036_eventora_retire_owner',
    sql: `
-- There is no Owner any more: the Super Admin runs the platform and each client has Admins. Anyone who was an Owner becomes a Super Admin
-- (the same reach they had, so nobody is locked out), then the Owner role itself is removed.
insert into memberships (user_id, role_id, org_id, granted_by)
select m.user_id, (select id from roles where key = 'super_admin'), m.org_id, m.granted_by
  from memberships m join roles r on r.id = m.role_id
 where r.key = 'owner' and m.event_id is null and exists (select 1 from roles where key = 'super_admin')
on conflict do nothing;
delete from memberships where role_id in (select id from roles where key = 'owner') and exists (select 1 from roles where key = 'super_admin');
delete from roles where key = 'owner' and exists (select 1 from roles where key = 'super_admin');
`,
  },
  {
    name: '037_eventora_desk_view',
    sql: `
-- The registration desk no longer opens a guest's ID document. It is shown a cut-out of the face (and, if someone marked it, the printed name) and nothing else.
-- The boxes are fractions of the picture (0 to 1). desk_source says who set the face box: 'auto' (found by the server) or 'manual' (marked by hotel reception or the event team).
alter table guest_documents add column if not exists desk_face jsonb;
alter table guest_documents add column if not exists desk_name jsonb;
alter table guest_documents add column if not exists desk_source text;
alter table guest_documents add column if not exists desk_checked_at timestamptz;
alter table guest_documents add column if not exists desk_by uuid references users(id) on delete set null;
`,
  },
  {
    name: '038_eventora_mail_queue',
    sql: `
-- Real sending. An email can now wait in a queue (status 'queued') until it is sent, and 'sending' while one copy of the app is handing it to the mail service.
-- A queued email is picked up again if the mail service was busy or the daily limit was reached. 'logged' still means: saved but no mail service was set up at the time (it is never sent later).
alter table email_log add column if not exists sent_at timestamptz;
alter table email_log add column if not exists attempts int not null default 0;
alter table email_log add column if not exists claimed_at timestamptz;
alter table email_log add column if not exists provider text;
alter table email_log add column if not exists provider_id text;
-- How many times a person pressed "Retry" for this email. The mail service ignores a second copy of the same request, so each manual retry uses a new number.
alter table email_log add column if not exists retries int not null default 0;
create index if not exists email_log_queue_idx on email_log (created_at) where status in ('queued','sending');
create index if not exists email_log_event_status_idx on email_log (event_id, status) where event_id is not null;

-- A message set to go out on a later day. Who gets it, and each person's itinerary text, are worked out on the day it is sent.
create table if not exists email_jobs (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events(id) on delete cascade,
  created_by uuid references users(id) on delete set null,
  subject text not null,
  body text not null,
  grp text not null,
  extra text not null default '',
  only_new boolean not null default true,
  send_on date not null,
  status text not null default 'scheduled' check (status in ('scheduled','running','done','cancelled','failed')),
  result text,
  created_at timestamptz not null default now(),
  ran_at timestamptz
);
create index if not exists email_jobs_due_idx on email_jobs (send_on) where status = 'scheduled';
create index if not exists email_jobs_event_idx on email_jobs (event_id, send_on);
`,
  },
  {
    name: '039_eventora_event_venues',
    sql: `
-- An event can have more than one venue. events.venue keeps the names joined with "; " so every place that shows one line of text still works.
create table if not exists event_venues (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events(id) on delete cascade,
  position int not null default 0,
  name text not null,
  created_at timestamptz not null default now()
);
create index if not exists event_venues_event_idx on event_venues (event_id, position);
-- Events that already have a venue get it as their first row.
insert into event_venues (event_id, position, name)
select id, 0, btrim(venue) from events
where btrim(venue) <> '' and not exists (select 1 from event_venues v where v.event_id = events.id);
`,
  },
  {
    name: '040_eventora_event_bin',
    sql: `
-- Deleting an event moves it to the Bin: deleted_at is the moment it was deleted. It can be restored for 30 days; after that it is removed for good.
alter table events add column if not exists deleted_at timestamptz;
create index if not exists events_deleted_idx on events (deleted_at) where deleted_at is not null;
-- A guest no longer sees an event that is in the Bin (same columns as before).
create or replace view v_attendee_portal as
select r.id as registration_id, r.user_id, r.status as registration_status, r.created_at as registered_at,
       e.id as event_id, e.slug, e.title, e.description, e.venue, e.timezone, e.starts_at, e.ends_at,
       e.status as event_status, e.guest_list_visibility
from registrations r
join events e on e.id = r.event_id
where e.deleted_at is null;
`,
  },
  {
    name: '041_eventora_sections_creator_approval',
    sql: `
-- Who made the event: shown on the Events page and on Details. Older events take it from the audit log when it recorded the creation.
alter table events add column if not exists created_by uuid references users(id) on delete set null;
update events e set created_by = a.actor_id
from (select distinct on (entity_id) entity_id, actor_id from audit_log where action = 'event.created' and actor_id is not null order by entity_id, created_at) a
where a.entity_id = e.id::text and e.created_by is null;

-- Every registration is reviewed before it is confirmed, for every event (the switch is gone from Setup).
update events set approval_required = true where not approval_required;
alter table events alter column approval_required set default true;

-- Description sections of the public page: a "Session" section (kind = 'session', one per event) and any others the team adds.
create table if not exists event_sections (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events(id) on delete cascade,
  kind text not null default 'custom' check (kind in ('session','custom')),
  position int not null default 0,
  title text not null,
  body text not null default '',
  created_at timestamptz not null default now()
);
create unique index if not exists event_sections_session_idx on event_sections (event_id) where kind = 'session';
create index if not exists event_sections_event_idx on event_sections (event_id, position);

-- Speakers on the public page. The photo is optional: show_image switches it on or off without losing the upload.
create table if not exists event_speakers (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events(id) on delete cascade,
  position int not null default 0,
  name text not null,
  role text not null default '',
  bio text not null default '',
  show_image boolean not null default false,
  image_mime text,
  image_data bytea,
  image_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists event_speakers_event_idx on event_speakers (event_id, position);

-- Cards on the public page, shown two to a row. They are added, moved and removed a row (two cards) at a time, so the count is always even.
create table if not exists event_cards (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events(id) on delete cascade,
  position int not null default 0,
  title text not null,
  body text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists event_cards_event_idx on event_cards (event_id, position);

-- Questions and answers on the public page.
create table if not exists event_faqs (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events(id) on delete cascade,
  position int not null default 0,
  question text not null,
  answer text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists event_faqs_event_idx on event_faqs (event_id, position);
`,
  },
  {
    name: '042_eventora_public_page_polish',
    sql: `
-- Taglines under the event title (up to three short lines, one per line), an optional heading for the cards, and the venue's Google Maps link.
alter table events add column if not exists taglines text not null default '';
alter table events add column if not exists cards_heading text not null default '';
alter table events add column if not exists map_url text not null default '';

-- Speakers: optional links shown as small icons on the card.
alter table event_speakers add column if not exists linkedin_url text not null default '';
alter table event_speakers add column if not exists x_url text not null default '';
alter table event_speakers add column if not exists instagram_url text not null default '';
alter table event_speakers add column if not exists website_url text not null default '';

-- Cards: an optional picture above the title, with a switch (the upload is kept when the switch is off).
alter table event_cards add column if not exists show_image boolean not null default false;
alter table event_cards add column if not exists image_mime text;
alter table event_cards add column if not exists image_data bytea;
alter table event_cards add column if not exists image_at timestamptz;
`,
  },
  {
    name: '043_eventora_trip_fields',
    sql: `
-- Itinerary: a new status "Not booked" for cab, flight and stay entries, and the room occupancy of a stay (Single, Double, Triple or Quad).
alter table travel_bookings drop constraint if exists travel_bookings_status_check;
alter table travel_bookings add constraint travel_bookings_status_check check (status in ('booked','not_booked','changed','delayed','cancelled'));
alter table travel_bookings add column if not exists occupancy text not null default '';
`,
  },
  {
    name: '044_eventora_reminders',
    sql: `
-- Due-date reminders (the bell and the pop-up): which reminder a person has already seen. A reminder is one task, one kind
-- (d1 = one day left, d0 = last day) and the due date it was for, so moving a due date brings the reminder back.
create table if not exists notification_seen (
  user_id uuid not null references users(id) on delete cascade,
  task_id uuid not null references event_tasks(id) on delete cascade,
  kind text not null check (kind in ('d1','d0')),
  due_on date not null,
  seen_at timestamptz not null default now(),
  primary key (user_id, task_id, kind, due_on)
);
create index if not exists notification_seen_user on notification_seen (user_id);
`,
  },
  {
    name: '045_eventora_media_chunks',
    sql: `
-- Big photos and videos are uploaded in pieces (a request to Vercel cannot be over about 4.5 MB). A piece waits here until the last one arrives.
-- A finished video stays in its pieces (event_media.storage = 'chunks', chunk_bytes = the size of every piece but the last) and is played back from them.
create table if not exists media_chunks (
  media_id uuid not null,
  idx int not null,
  user_id uuid references users(id) on delete cascade,
  event_id uuid references events(id) on delete cascade,
  data bytea not null,
  created_at timestamptz not null default now(),
  primary key (media_id, idx)
);
create index if not exists media_chunks_created on media_chunks (created_at);
alter table event_media add column if not exists chunk_bytes int;
alter table event_media drop constraint if exists event_media_storage_check;
alter table event_media add constraint event_media_storage_check check (storage in ('db','disk','chunks'));
`,
  },
  {
    name: '046_eventora_email_attachments',
    sql: `
-- Files attached to the emails sent from an event's Email tab. A file is stored once; every email of that send (and a scheduled message) points to it by id.
create table if not exists email_attachments (
  id uuid primary key default gen_random_uuid(),
  event_id uuid references events(id) on delete cascade,
  uploaded_by uuid references users(id) on delete set null,
  file_name text not null,
  mime text not null,
  size_bytes int not null,
  data bytea not null,
  created_at timestamptz not null default now()
);
create index if not exists email_attachments_event on email_attachments (event_id);
alter table email_log add column if not exists files uuid[];
alter table email_jobs add column if not exists files uuid[];
`,
  },
  {
    name: '047_eventora_contact_category',
    sql: `
-- Contacts: a category (what this person is responsible for, for example Registration or Travel and cab) and a switch that shows the
-- contact as a card on the event's public page. The contacts that were on the public page until now keep showing there.
alter table event_contacts add column if not exists category text not null default '';
alter table event_contacts add column if not exists show_public boolean not null default false;
update event_contacts set show_public = true where group_id is null and not is_escalation;
`,
  },
  {
    name: '048_eventora_event_reminders',
    sql: `
-- Reminders other than task due dates (the event itself, a person's own flight, cab or stay, a meal, a missing document): which of them a
-- person has already seen. ref says what the reminder is about (for example ev:<event id>), kind is d1 (tomorrow) or d0 (today), on_date is its day.
create table if not exists reminder_seen (
  user_id uuid not null references users(id) on delete cascade,
  ref text not null,
  kind text not null check (kind in ('d1','d0')),
  on_date date not null,
  seen_at timestamptz not null default now(),
  primary key (user_id, ref, kind, on_date)
);
create index if not exists reminder_seen_user on reminder_seen (user_id);
`,
  },
  {
    name: '049_eventora_show_places',
    sql: `
-- The public page no longer shows how many places are left unless the team switches it on for the event.
alter table events add column if not exists show_places boolean not null default false;
`,
  },
  {
    name: '050_eventora_requests',
    sql: `
-- Requests: a guest (from the attendee portal) or a client (from the client board) asks the event team for something, such as a cab, a hotel
-- room, a flight or anything else. The team approves or declines it with an optional reply, and the person who asked gets a notification.
create table if not exists event_requests (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  source text not null default 'guest' check (source in ('guest','client')),
  kind text not null default 'other' check (kind in ('cab','hotel','flight','meals','other')),
  details text not null default '',
  needed_on date,
  status text not null default 'pending' check (status in ('pending','approved','declined','cancelled')),
  reply text not null default '',
  decided_by uuid references users(id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists event_requests_event on event_requests (event_id, status, created_at desc);
create index if not exists event_requests_user on event_requests (user_id, created_at desc);
-- The team roles that run events answer requests; guests and clients send them.
insert into role_permissions (role_id, permission)
select r.id, 'request.manage' from roles r
where r.key in ('admin','owner','super_admin','event_manager')
on conflict do nothing;
insert into role_permissions (role_id, permission)
select r.id, 'request.create' from roles r
where r.key in ('client','attendee')
on conflict do nothing;
`,
  },
];
