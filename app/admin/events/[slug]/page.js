import Link from 'next/link';
import EventFrame, { Hid, loadAdminEvent } from '@/components/EventFrame.js';
import { Stat } from '@/components/ui.js';
import { deleteEvent, duplicateEvent, updateEvent } from '@/app/actions/admin.js';
import { moveEventToClient } from '@/app/actions/clients.js';
import { isPlatformUser } from '@/lib/permissions.js';
import { db } from '@/lib/db.js';
import { can } from '@/lib/permissions.js';
import { toInput, FORMATS } from '@/lib/format.js';
import { eventFeatures } from '@/lib/features.js';
import FormatPicker from '@/components/FormatPicker.js';
import StartEndFields from '@/components/StartEndFields.js';
import PublicPageEditor from '@/components/PublicPageEditor.js';
import { venuesOf } from '@/lib/venues.js';

export const dynamic = 'force-dynamic';

export default async function EventDetails({ params, searchParams }) {
  const { slug } = await params;
  const sp = await searchParams;
  const { user, event: e } = await loadAdminEvent(slug);
  const mayDuplicate = await can(user.id, 'event.create');
  const platform = await isPlatformUser(user.id);
  const clients = platform ? await db.rows(`select id, name, status from clients order by is_default desc, name`) : [];
  const owner = platform ? clients.find((c) => c.id === e.client_id) : null;
  const s = await db.one('select * from v_event_dashboard where event_id = $1', [e.id]);
  const features = await eventFeatures(e.id);
  const venues = await venuesOf(db, e);
  // The public page editor (hero picture and registration form) opens under Details and Agenda when its switch is on.
  const canPublic = await can(user.id, 'event.setup', e.id);
  const publicOpen = canPublic && sp.open === 'public';
  const base = `/admin/events/${e.slug}`;
  const awaiting = (await db.one(`select count(*)::int as n from registrations where event_id = $1 and status = 'pending'`, [e.id])).n;
  return (
    <EventFrame event={e} sp={sp}>
      <div className="grid stats">
        <Stat value={s.registrations} label="Registered" note={e.capacity ? `of ${e.capacity} places` : null} />
        <Stat value={s.confirmed} label="Confirmed" />
        <Stat value={s.attended} label="Checked in" />
        <Stat value={(s.waitlisted || 0) + (awaiting || 0)} label="Pending review" tone={(s.waitlisted || 0) + (awaiting || 0) ? 'amber' : undefined} note={(s.waitlisted || 0) + (awaiting || 0) ? 'Confirm or reject' : null} />
        {/* A module that is switched off in Setup has no tile here either. */}
        {features.has('polls') ? <Stat value={s.votes} label="Poll votes" note={s.open_polls ? `${s.open_polls} live` : null} /> : null}
        {features.has('feedback') ? <Stat value={s.feedback_responses} label="Feedback replies" /> : null}
      </div>

      <form action={updateEvent} className="card">
        <h2>Event details</h2>
        <p className="muted small">Change anything here and press Save. Times are in IST.</p>
        <Hid eventId={e.id} />
        <div className="form-grid">
          <div className="span-2"><label htmlFor="title">Title</label><input id="title" name="title" defaultValue={e.title} required /></div>
          <StartEndFields defaultStarts={toInput(e.starts_at)} defaultEnds={toInput(e.ends_at)} />
          <div><label htmlFor="status">Status</label>
            <select id="status" name="status" defaultValue={e.status}><option value="draft">Draft (hidden)</option><option value="open">Open for registration</option><option value="closed">Closed</option><option value="archived">Archived</option></select></div>
          <div><label htmlFor="vis">Guest list shown to attendees</label>
            <select id="vis" name="guest_list_visibility" defaultValue={e.guest_list_visibility}><option value="hidden">Hidden</option><option value="names">Names only</option><option value="names_company">Names and companies</option></select></div>
          <div><label htmlFor="capacity">Capacity (seats)</label><input id="capacity" name="capacity" type="number" min="0" defaultValue={e.capacity ?? ''} placeholder="No limit" /></div>
          <FormatPicker formats={FORMATS} defaultFormat={e.format} defaultVenues={venues} defaultLink={e.online_url} />
        </div>
        <div className="split-2">
          <div><label htmlFor="description">Description</label><textarea id="description" name="description" rows={5} defaultValue={e.description} /></div>
          <div><label htmlFor="agenda">Agenda</label>
            <textarea id="agenda" name="agenda" rows={5} defaultValue={e.agenda} placeholder={'One line per session, for example:\n10:00  Registration and coffee\n10:45  Opening keynote (Dr. Leela Menon)\n12:45  Lunch and networking'} />
            <p className="muted small" style={{ margin: '4px 0 0' }}>Guests see this on the event page and in their portal, line by line.</p></div>
        </div>
        <button>Save event</button>
      </form>

      {canPublic ? (
        <section className="card pp-toggle-card" id="public-page">
          <div className="pp-toggle-head">
            <div>
              <h2>Public page</h2>
              <p className="muted small">The hero picture at the top of the event page and the registration form guests fill in. Switch it on to edit them here.</p>
            </div>
            <Link className={`pp-switch${publicOpen ? ' on' : ''}`} role="switch" aria-checked={publicOpen} aria-label="Edit the public page here"
              href={publicOpen ? `${base}#public-page` : `${base}?open=public#public-page`} scroll={false} prefetch={false}>
              <i /><span>{publicOpen ? 'On' : 'Off'}</span>
            </Link>
          </div>
          {publicOpen ? <PublicPageEditor event={e} /> : null}
        </section>
      ) : null}

      {platform ? (
      <form action={moveEventToClient} className="card">
        <h2>Client</h2>
        <p className="muted small">This event belongs to <b>{owner?.name || 'a client'}</b>. Only that client's admins and team (and you) can see it. Choose another client to move it, with its guests and registrations; the current client loses access at once.</p>
        <input type="hidden" name="event_id" value={e.id} /><input type="hidden" name="back" value="event" />
        <div className="form-grid">
          <div><label htmlFor="mv_client">Move to</label>
            <select id="mv_client" name="client_id" defaultValue={e.client_id}>
              {clients.map((c) => <option key={c.id} value={c.id} disabled={c.status !== 'active'}>{c.name}{c.status !== 'active' ? ' (archived)' : ''}</option>)}
            </select></div>
        </div>
        <button className="secondary" data-confirm="The current client's admins and team will no longer see this event. Its team members who do not belong to the new client lose their access to it." data-confirm-label="Move event" data-confirm-title="Move this event to another client?">Move event</button>
      </form>
      ) : null}

      <div className="grid two pair">
      {mayDuplicate ? (
      <form action={duplicateEvent} className="card">
        <h2>Duplicate this event</h2>
        <p className="muted small">Makes a new draft event with the same details, setup, plan and checklist. Guests, registrations, hosts, itinerary, hotel, budget and documents start empty, and every task starts as pending.</p>
        <Hid eventId={e.id} />
        <div className="form-grid">
          <div className="span-2"><label htmlFor="dup_title">Title of the new event</label><input id="dup_title" name="title" defaultValue={`Copy of ${e.title}`.slice(0, 200)} required /></div>
        </div>
        <button className="secondary">Duplicate event</button>
      </form>
      ) : null}

      <div className="card folded">
        <h2>Delete this event</h2>
        <p className="muted small">The event moves to the Bin, and guests and the team stop seeing it. You can restore it from the Bin on the Events page for 30 days; after that it is removed for good.</p>
        <form action={deleteEvent}><Hid eventId={e.id} /><button className="danger small" style={{ marginTop: 0 }} data-confirm="The event moves to the Bin, and nobody sees it any more. You can restore it from the Bin on the Events page for 30 days, with its plan, guests, itinerary and budget. After 30 days it is removed for good." data-confirm-label="Move to Bin" data-confirm-title={`Delete "${e.title}"?`}>Delete event</button></form>
      </div>
      </div>
    </EventFrame>
  );
}
