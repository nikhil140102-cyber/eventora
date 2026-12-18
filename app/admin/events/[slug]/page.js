import Link from 'next/link';
import EventFrame, { Hid, loadAdminEvent } from '@/components/EventFrame.js';
import { Stat } from '@/components/ui.js';
import { deleteEvent, duplicateEvent, updateEvent } from '@/app/actions/admin.js';
import { db } from '@/lib/db.js';
import { can } from '@/lib/permissions.js';
import { toInput, fmtDate, FORMATS } from '@/lib/format.js';
import { eventFeatures } from '@/lib/features.js';
import { binDays } from '@/lib/bin.js';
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
  const s = await db.one('select * from v_event_dashboard where event_id = $1', [e.id]);
  const features = await eventFeatures(e.id);
  const venues = await venuesOf(db, e);
  // The public page editor (hero picture and registration form) opens under Details and Agenda when its switch is on.
  // The card only shows while the "Landing page" module is on in Setup for this event.
  const canPublic = features.has('landing') && (await can(user.id, 'event.setup', e.id));
  const publicOpen = canPublic && sp.open === 'public';
  const keepDays = await binDays();
  const maker = e.created_by ? await db.one('select full_name as name from users where id = $1', [e.created_by]) : null;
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
        <p className="muted small">Change anything here and press Save. Times are in IST.{maker ? <> Created by <b>{maker.name}</b>.</> : null}{e.created_at ? <> Created on <b>{fmtDate(e.created_at, e.timezone)}</b>.</> : null}</p>
        <Hid eventId={e.id} />
        <div className="form-grid">
          <div className="span-2"><label htmlFor="title">Title</label><input id="title" name="title" defaultValue={e.title} required /></div>
          <StartEndFields defaultStarts={toInput(e.starts_at)} defaultEnds={toInput(e.ends_at)} />
          <div><label htmlFor="status">Status</label>
            <select id="status" name="status" defaultValue={e.status}><option value="draft">Draft (hidden)</option><option value="open">Open for registration</option><option value="closed">Closed</option><option value="archived">Archived</option></select></div>
          <div><label htmlFor="vis">Guest list shown to attendees</label>
            <select id="vis" name="guest_list_visibility" defaultValue={e.guest_list_visibility}><option value="hidden">Hidden</option><option value="names">Names only</option><option value="names_company">Names and companies</option></select></div>
          <div><label htmlFor="capacity">Capacity (seats)</label><input id="capacity" name="capacity" type="number" min="0" defaultValue={e.capacity ?? ''} placeholder="No limit" />
            <label className="tog" style={{ marginTop: 8 }}><input type="checkbox" name="show_places" defaultChecked={!!e.show_places} /><i /> Show the places left on the public page</label></div>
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
        <p className="muted small">The event moves to the Bin, and guests and the team stop seeing it. You can restore it from the Bin on the Events page for {keepDays} days; after that it is removed for good.</p>
        <form action={deleteEvent}><Hid eventId={e.id} /><button className="danger small" style={{ marginTop: 0 }} data-confirm={`The event moves to the Bin, and nobody sees it any more. You can restore it from the Bin on the Events page for ${keepDays} days, with its plan, guests, itinerary and budget. After ${keepDays} days it is removed for good.`} data-confirm-label="Move to Bin" data-confirm-title={`Delete "${e.title}"?`}>Delete event</button></form>
      </div>
      </div>
    </EventFrame>
  );
}
