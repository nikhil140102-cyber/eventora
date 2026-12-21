// Every permission the app checks, in the order shown on the Roles & access screen.
export const PERMISSIONS = [
  { key: 'dashboard.view', group: 'Events', label: 'Open the event-day dashboard' },
  { key: 'event.create', group: 'Events', label: 'Create events' },
  { key: 'event.edit', group: 'Events', label: 'Edit events, agenda and open the admin area' },
  { key: 'plan.manage', group: 'Events', label: 'Plan an event: stages and tasks' },
  { key: 'event.setup', group: 'Events', label: 'Choose an event\'s features, landing-page links, extras and the landing sync key' },
  { key: 'itinerary.manage', group: 'Events', label: 'Manage the itinerary: pickups, transfers and per-guest items' },
  { key: 'travel.manage', group: 'Events', label: 'Travel: guest flights and hotel stays, hotel and flight options, the cab list and cab quotes' },
  { key: 'budget.view', group: 'Events', label: 'See an event\'s budget, expenses and profit' },
  { key: 'budget.manage', group: 'Events', label: 'Edit an event\'s budget and record expenses' },
  { key: 'registration.view', group: 'Registrations', label: 'View registrations' },
  { key: 'registration.manage', group: 'Registrations', label: 'Add, edit, cancel and remove registrations' },
  { key: 'registration.approve', group: 'Registrations', label: 'Accept or reject registrations (sends the access email)' },
  { key: 'document.review', group: 'Registrations', label: 'See guests\' ID documents, verify or reject them and chase missing ones' },
  { key: 'registration.checkin', group: 'Registrations', label: 'Check people in on event day' },
  { key: 'registration.export', group: 'Registrations', label: 'Download registrations as CSV' },
  { key: 'registration.resend_login', group: 'Registrations', label: 'Resend a login to an attendee' },
  { key: 'guest.view', group: 'Engagement', label: 'View the guest list' },
  { key: 'guest.manage', group: 'Engagement', label: 'Add, edit and remove guests' },
  { key: 'reception.desk', group: 'Engagement', label: 'Registration desk: see everyone expected (guests and hosts) and mark who has arrived' },
  { key: 'reception.edit', group: 'Engagement', label: 'Registration desk: edit the list during check-in (change a name, company, designation or type, set arrival, add a walk-in)' },
  { key: 'reception.id_check', group: 'Engagement', label: 'Registration desk: when a pass is scanned, see the guest\'s ID blurred, with only the photo and name clear, and confirm the face matches before checking them in' },
  { key: 'document.original', group: 'Registrations', label: 'Hotel reception: open guests\' ID documents exactly as they were uploaded, and mark the face and name the registration desk is shown' },
  { key: 'contact.manage', group: 'Engagement', label: 'Manage points of contact' },
  { key: 'request.manage', group: 'Engagement', label: 'Answer requests from guests and clients (cab, hotel, anything else): approve or decline them' },
  { key: 'poll.manage', group: 'Engagement', label: 'Create and edit polls' },
  { key: 'poll.control', group: 'Engagement', label: 'Open and close polls' },
  { key: 'feedback.manage', group: 'Engagement', label: 'Edit the feedback form' },
  { key: 'feedback.results', group: 'Engagement', label: 'See feedback results' },
  { key: 'report.view', group: 'Engagement', label: 'Client view: guest list and feedback summary for their events' },
  { key: 'database.view', group: 'Organisation', label: 'Open the People database: everyone who registered or was a guest at any event, and mark people as do-not-contact' },
  { key: 'database.export', group: 'Organisation', label: 'Download the People database as CSV' },
  { key: 'email.view', group: 'Organisation', label: 'See email templates and the sent log' },
  { key: 'email.template', group: 'Organisation', label: 'Edit email templates' },
  { key: 'email.send', group: 'Organisation', label: 'Send emails to attendees, guests and other people' },
  { key: 'user.manage', group: 'Organisation', label: 'Manage users: edit, set or reset passwords, activate or deactivate' },
  { key: 'role.manage', group: 'Organisation', label: 'Create roles and change what each role can do' },
  { key: 'audit.view', group: 'Organisation', label: 'View the audit log' },
  { key: 'platform.manage', group: 'Platform', label: 'Platform settings, owner accounts and data retention (Super Admin only)' },
  { key: 'vendor.view', group: 'Vendor', label: 'Vendor view: the cab and hotel lists of events they are assigned to, and add their own cab quote' },
  { key: 'portal.view', group: 'Attendee', label: 'Use the attendee portal' },
  { key: 'poll.vote', group: 'Attendee', label: 'Vote in polls' },
  { key: 'feedback.submit', group: 'Attendee', label: 'Send feedback' },
  { key: 'request.create', group: 'Attendee', label: 'Send requests to the event team (a cab, a hotel, anything else). Also used by the client view' },
  { key: 'photo.upload', group: 'Attendee', label: 'Upload photos and videos (Photo wall)' },
];

// Permissions only the Super Admin holds. Nobody can be given them from the Roles screen.
export const SUPER_ONLY = ['platform.manage'];

// Roles that ship with the app. They cannot be deleted; the Super Admin role cannot be edited. (An older 'owner' key stays listed so nobody can create a role with that name.)
export const SYSTEM_ROLES = ['super_admin', 'owner', 'admin', 'event_manager', 'photographer', 'intern', 'vendor', 'client', 'attendee', 'hotel_reception'];
// Roles whose permissions are fixed (always everything they are meant to have).
export const LOCKED_ROLES = ['super_admin'];

// The roles Eventora shows and lets people assign: Super Admin, Admin, Registration desk, Hotel reception, Photographer, Intern and Guest (the attendee role).
// The other built-in roles (owner, event manager, vendor, client) stay in the code so older accounts keep working.
// They cannot be picked from the screens.
export const VISIBLE_ROLES = ['super_admin', 'admin', 'reception', 'hotel_reception', 'photographer', 'intern', 'attendee'];
// Roles that can be given for one event (the person picks the event) or, with no event chosen, for a whole client (every event of that client).
export const FLEXIBLE_ROLES = ['hotel_reception'];
export const scopeLabel = (r) => (FLEXIBLE_ROLES.includes(r.key) ? 'one event or a whole client' : r.scope === 'event' ? 'one event' : 'organisation');
