import Link from 'next/link';
import EventFrame, { Hid, loadAdminEvent } from '@/components/EventFrame.js';
import { Progress, Stat } from '@/components/ui.js';
import { deleteEvent, duplicateEvent, updateEvent } from '@/app/actions/admin.js';
import { moveEventToClient } from '@/app/actions/clients.js';
import { isPlatformUser } from '@/lib/permissions.js';
import { db } from '@/lib/db.js';
import { can } from '@/lib/permissions.js';
import { toInput, FORMATS } from '@/lib/format.js';
import FormatPicker from '@/components/FormatPicker.js';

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
  const awaiting = (await db.one(`select count(*)::int as n from registrations where event_id = $1 and status = 'pending'`, [e.id])).n;
  return (
    <EventFrame event={e} sp={sp}>
      <div className="grid stats">
        <Stat value={s.registrations} label="Registered" note={e.capacity ? `of ${e.capacity} places` : null} />
        <Stat value={s.confirmed} label="Confirmed" />
        <Stat value={s.attended} label="Checked in" />
        <Stat value={(s.waitlisted || 0) + (awaiting || 0)} label="Pending review" tone={(s.waitlisted || 0) + (awaiting || 0) ? 'amber' : undefined} note={(s.waitlisted || 0) + (awaiting || 0) ? 'Confirm or reject' : null} />
        <Stat value={s.votes} label="Poll votes" note={s.open_polls ? `${s.open_polls} live` : null} />
        <Stat value={s.feedback_responses} label="Feedback replies" />
      </div>
      {e.capacity ? <div className="card"><div className="row between"><b>Capacity</b><span className="muted small">{s.registrations} of {e.capacity}</span></div><div style={{ marginTop: 10 }}><Progress value={s.registrations} max={e.capacity} /></div></div> : null}

      <form action={updateEvent} className="card">
        <h2>Event details</h2>
        <p className="muted small">Change anything here and press Save. Times are in IST.</p>
        <Hid eventId={e.id} />
        <div className="form-grid">
          <div className="span-2"><label htmlFor="title">Title</label><input id="title" name="title" defaultValue={e.title} required /></div>
          <div><label htmlFor="starts_at">Starts</label><input id="starts_at" name="starts_at" type="datetime-local" defaultValue={toInput(e.starts_at)} /></div>
          <div><label htmlFor="ends_at">Ends</label><input id="ends_at" name="ends_at" type="datetime-local" defaultValue={toInput(e.ends_at)} /></div>
          <div><label htmlFor="status">Status</label>
            <select id="status" name="status" defaultValue={e.status}><option value="draft">Draft (hidden)</option><option value="open">Open for registration</option><option value="closed">Closed</option><option value="archived">Archived</option></select></div>
          <div><label htmlFor="vis">Guest list shown to attendees</label>
            <select id="vis" name="guest_list_visibility" defaultValue={e.guest_list_visibility}><option value="hidden">Hidden</option><option value="names">Names only</option><option value="names_company">Names and companies</option></select></div>
          <div><label htmlFor="capacity">Capacity (seats)</label><input id="capacity" name="capacity" type="number" min="0" defaultValue={e.capacity ?? ''} placeholder="No limit" /></div>
          <FormatPicker formats={FORMATS} defaultFormat={e.format} defaultVenue={e.venue} defaultLink={e.online_url} />
        </div>
        <div className="split-2">
          <div><label htmlFor="description">Description</label><textarea id="description" name="description" rows={5} defaultValue={e.description} /></div>
          <div><label htmlFor="agenda">Agenda</label>
            <textarea id="agenda" name="agenda" rows={5} defaultValue={e.agenda} placeholder={'One line per session, for example:\n10:00  Registration and coffee\n10:45  Opening keynote (Dr. Leela Menon)\n12:45  Lunch and networking'} />
            <p className="muted small" style={{ margin: '4px 0 0' }}>Guests see this on the event page and in their portal, line by line.</p></div>
        </div>
        <p className="muted small" style={{ margin: '4px 0 12px' }}>The picture at the top of the public page and the registration form are in the <Link href={`/admin/events/${e.slug}/public`}>Public page</Link> tab.</p>
        <button>Save event</button>
      </form>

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
        <p className="muted small">Only a draft event with no registrations can be deleted. For anything else, set the status to Archived.</p>
        <form action={deleteEvent}><Hid eventId={e.id} /><button className="danger small" style={{ marginTop: 0 }} data-confirm="This permanently deletes the event with its plan, guests, itinerary, budget and everything else attached to it. This cannot be undone." data-confirm-title={`Delete "${e.title}"?`}>Delete event</button></form>
      </div>
      </div>
    </EventFrame>
  );
}
