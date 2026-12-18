import Link from 'next/link';
import Logo from '@/components/Logo.js';
import MobileNav from '@/components/MobileNav.js';
import SideToggle from '@/components/SideToggle.js';
import ThemeToggle from '@/components/ThemeToggle.js';
import NotificationBell from '@/components/NotificationBell.js';
import { remindersFor } from '@/lib/reminders.js';
import { markRemindersSeen } from '@/app/actions/reminders.js';
import { requireUser } from '@/lib/auth.js';
import { clientFilter, eventScope, isPlatformUser, orgWide, userPermissions, userRoles } from '@/lib/permissions.js';
import { db } from '@/lib/db.js';
import { logout } from '@/app/actions/auth.js';

function Item({ href, icon, label, active, id, badge, sub }) {
  return (
    <Link href={href} title={label} className={`nav${sub ? ' sub' : ''}${active === id ? ' act' : ''}`}>
      {sub ? null : <span className="ic">{icon}</span>}
      <span className="lbl">{label}</span>
      {badge ? <span className="n">{badge}</span> : null}
    </Link>
  );
}

// The dashboard frame used by every signed-in role: sidebar, top bar and the page area.
// `active` is the id of the sidebar item to highlight, e.g. 'overview', 'events', 'event:demo-summit-2027'.
// A guest inside an event passes `portalNav` (the event card and tabs, drawn into the sidebar), `crumb` (the trail in the top bar) and `topExtra` (the help desk button).
export default async function Dash({ active, children, portalNav, crumb, topExtra }) {
  const user = await requireUser();
  const [perms, roles, isAdmin, platform, myClients] = await Promise.all([userPermissions(user.id), userRoles(user.id), orgWide(user.id, 'event.edit'), isPlatformUser(user.id), clientFilter(user.id)]);
  const staffScope = await eventScope(user.id, 'dashboard.view');
  const isStaff = !isAdmin && (staffScope === 'all' || staffScope.length > 0);
  const isAttendee = !isAdmin && !isStaff && perms.has('portal.view');
  const isPhotographer = !isAdmin && perms.has('photo.upload');
  const vendorScope = !isAdmin && !isStaff && !isAttendee && perms.has('vendor.view') ? await eventScope(user.id, 'vendor.view') : [];
  const isVendor = vendorScope === 'all' || vendorScope.length > 0;
  const clientScope = !isAdmin && !isStaff && !isAttendee && perms.has('report.view') ? await eventScope(user.id, 'report.view') : [];
  const isClient = clientScope === 'all' || clientScope.length > 0;
  const receptionScope = !isAdmin && !isStaff && !isAttendee && perms.has('reception.desk') ? await eventScope(user.id, 'reception.desk') : [];
  const isReception = receptionScope === 'all' || receptionScope.length > 0;

  // The Photo wall link is always there for a Super Admin. For everyone else it shows only while at least one event they can reach has "Pictures and videos" switched on in Setup.
  let photoWall = platform;
  if (!platform && (isAdmin || isPhotographer)) {
    const photoScope = isAdmin ? 'all' : await eventScope(user.id, 'photo.upload');
    photoWall = (await db.one(
      `select exists (select 1 from event_features f join events e on e.id = f.event_id
        where f.feature_key = 'media' and f.enabled and e.deleted_at is null
          and ($1::uuid[] is null or e.client_id = any($1::uuid[])) and ($2::uuid[] is null or e.id = any($2::uuid[]))) as on`,
      [isAdmin ? myClients : null, photoScope === 'all' ? null : photoScope]
    )).on;
  }

  let events = [];
  // An admin sees the events of their own client(s) only; a Super Admin sees every client's.
  if (isAdmin) events = await db.rows('select slug, title, status from events where deleted_at is null and ($1::uuid[] is null or client_id = any($1::uuid[])) order by starts_at nulls last', [myClients]);
  else if (isStaff)
    events =
      staffScope === 'all'
        ? await db.rows('select slug, title, status from events where deleted_at is null order by starts_at nulls last')
        : await db.rows('select slug, title, status from events where deleted_at is null and id = any($1::uuid[]) order by starts_at nulls last', [staffScope]);
  else if (isAttendee)
    events = await db.rows(`select slug, title, event_status as status from v_attendee_portal where user_id = $1 and registration_status <> 'cancelled' order by starts_at nulls last`, [user.id]);

  if (isVendor)
    events = vendorScope === 'all'
      ? await db.rows('select slug, title, status from events where deleted_at is null order by starts_at nulls last')
      : await db.rows('select slug, title, status from events where deleted_at is null and id = any($1::uuid[]) order by starts_at nulls last', [vendorScope]);
  if (isReception)
    events = receptionScope === 'all'
      ? await db.rows('select slug, title, status from events where deleted_at is null order by starts_at nulls last')
      : await db.rows('select slug, title, status from events where deleted_at is null and id = any($1::uuid[]) order by starts_at nulls last', [receptionScope]);
  if (isClient)
    events = clientScope === 'all'
      ? await db.rows('select slug, title, status from events where deleted_at is null order by starts_at nulls last')
      : await db.rows('select slug, title, status from events where deleted_at is null and id = any($1::uuid[]) order by starts_at nulls last', [clientScope]);

  const clientNames = !platform && myClients && myClients.length ? (await db.rows('select name from clients where id = any($1::uuid[]) order by lower(name)', [myClients])).map((c) => c.name) : [];
  const clientLabel = !platform && myClients === null ? 'All clients' : clientNames.length > 2 ? `${clientNames.slice(0, 2).join(', ')} +${clientNames.length - 2}` : clientNames.join(', ');
  // Due-date reminders for the bell. A problem here must never take the page down.
  let reminders = [];
  try { reminders = await remindersFor(user.id); } catch (err) { console.error('reminders failed', err); }
  const roleName = roles.length ? [...new Set(roles.map((r) => r.name))].join(', ') : 'Member';
  const initials = (user.full_name || user.email).split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();

  // Inside an event, keep the Events item of the sidebar highlighted.
  const cur = String(active || '').startsWith('event:') ? (isAdmin ? 'events' : isStaff ? 'staff' : isAttendee ? 'portal' : isVendor ? 'vendor' : isReception ? 'reception' : 'client') : active;

  return (
    <div className="app">
      <aside className="side">
        <div className="side-head">
          <Link href="/" className="logo"><Logo size={30} /></Link>
          <SideToggle />
        </div>

        {clientLabel ? <div className="client-chip" title={clientLabel === 'All clients' ? 'You see every client\'s events, team and guests' : "You see only this client's events, team and guests"}>{clientLabel}</div> : null}
        {isAdmin ? (
          <>
            <div className="sec">Run</div>
            <Item href="/admin" icon="◈" label="Overview" id="overview" active={cur} />
            <Item href="/admin/events" icon="▤" label="Events" id="events" active={cur} badge={events.length || null} />
            {perms.has('photo.upload') && photoWall ? <Item href="/photographer" icon="▨" label="Photo wall" id="photographer" active={cur} /> : null}
          </>
        ) : null}
        {isStaff ? (
          <>
            <div className="sec">Event day</div>
            <Item href="/staff" icon="◉" label="Events" id="staff" active={cur} />
          </>
        ) : null}
        {isAttendee && portalNav ? portalNav : null}
        {isAttendee && !portalNav ? (
          <>
            <div className="sec">Attend</div>
            <Item href="/portal" icon="❖" label="Events" id="portal" active={cur} />
          </>
        ) : null}
        {isClient ? (
          <>
            <div className="sec">Your events</div>
            <Item href="/client" icon="◈" label="Events" id="client" active={cur} />
          </>
        ) : null}
        {isReception ? (
          <>
            <div className="sec">Event day</div>
            <Item href="/reception" icon="✓" label="Registration desk" id="reception" active={cur} />
          </>
        ) : null}
        {isVendor ? (
          <>
            <div className="sec">Your events</div>
            <Item href="/vendor" icon="◈" label="Events" id="vendor" active={cur} />
          </>
        ) : null}
        {isPhotographer && photoWall ? (
          <>
            <div className="sec">Photos</div>
            <Item href="/photographer" icon="▨" label="Photo wall" id="photographer" active={cur} />
          </>
        ) : null}

        {isAdmin && (perms.has('email.view') || perms.has('user.manage') || perms.has('role.manage') || perms.has('audit.view') || perms.has('platform.manage') || platform) ? <div className="sec">Manage</div> : null}
        {isAdmin && platform ? <Item href="/admin/clients" icon="◫" label="Clients" id="clients" active={cur} /> : null}
        {isAdmin && perms.has('email.view') ? <Item href="/admin/emails" icon="✉" label="Emails" id="emails" active={cur} /> : null}
        {isAdmin && perms.has('user.manage') ? <Item href="/admin/users" icon="☻" label="Users" id="users" active={cur} /> : null}
        {isAdmin && perms.has('role.manage') ? <Item href="/admin/roles" icon="⚿" label="Roles & access" id="roles" active={cur} /> : null}
        {isAdmin && perms.has('audit.view') ? <Item href="/admin/audit" icon="☰" label="Audit log" id="audit" active={cur} /> : null}
        {isAdmin && perms.has('platform.manage') ? <Item href="/admin/platform" icon="⚙" label="Platform" id="platform" active={cur} /> : null}

        <div className="me">
          <Link href="/profile" className="av" title="My profile" aria-label="My profile">{initials}</Link>
          <Link href="/profile" className="me-name" title="My profile">{user.full_name || user.email}<small>{roleName}</small></Link>
          <form action={logout}><button className="linkbtn">Log out</button></form>
        </div>
      </aside>

      <div className="main">
        <div className="top">
          <MobileNav />
          <Link href="/" className="top-logo" aria-label="Eventora home"><Logo size={24} /></Link>
          {isAdmin && perms.has('user.manage') ? (
            <form action="/admin/users" method="get"><input className="search" name="q" placeholder="Search people by name, email or company…" /></form>
          ) : crumb ? <div className="top-crumb">{crumb}</div> : <div style={{ flex: 1 }} />}
          {crumb ? <div style={{ flex: 1 }} /> : null}
          {topExtra}
          <NotificationBell items={reminders} markSeen={markRemindersSeen} />
          <ThemeToggle />
          <span className="badge indigo">{roleName}</span>
        </div>
        <div className="page">{children}</div>
      </div>
    </div>
  );
}
