'use client';

import EventTypeSetup from '@/components/EventTypeSetup.js';
import FormatPicker from '@/components/FormatPicker.js';

// The "New event" form. Every new event starts from the standard plan; use "Duplicate this event" on the Details tab to copy an existing one.
export default function NewEventForm({ action, kinds, formats, features, clients = [] }) {
  const s = {};
  return (
    <form action={action} className="card narrow-form" id="new">
      <h2>New event</h2>
      <div>
        <EventTypeSetup kinds={kinds} features={features} defaultKind={s.kind || 'evening'}
          before={<>
            {clients.length > 1 ? (
              <div><label htmlFor="client_id">Client</label>
                <select id="client_id" name="client_id" required defaultValue="">
                  <option value="" disabled>Choose the client this event is for</option>
                  {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select></div>
            ) : clients.length === 1 ? <input type="hidden" name="client_id" value={clients[0].id} /> : null}
            <div><label htmlFor="title">Title</label><input id="title" name="title" required /></div>
            <div><label htmlFor="starts_at">Starts (IST)</label><input id="starts_at" name="starts_at" type="datetime-local" /></div>
            <div><label htmlFor="ends_at">Ends (IST, optional)</label><input id="ends_at" name="ends_at" type="datetime-local" /></div>
          </>}
          after={<>
            <FormatPicker formats={formats} defaultFormat={s.format || 'offline'} />
            <div><label htmlFor="capacity">Capacity (seats)</label><input id="capacity" name="capacity" type="number" min="0" defaultValue={s.capacity ?? ''} /></div>
          </>} />
        <div className="split-2">
          <div><label htmlFor="description">Description</label>
            <textarea id="description" name="description" rows={5} defaultValue={s.description || ''} /></div>
          <div><label htmlFor="agenda">Agenda</label>
            <textarea id="agenda" name="agenda" rows={5} placeholder={'One line per session, for example:\n10:00  Registration and coffee\n10:45  Opening keynote (Dr. Leela Menon)\n12:45  Lunch and networking'} />
            <div className="muted small" style={{ marginTop: 4 }}>Optional. Guests see it line by line. You can change it later on the Details tab.</div></div>
        </div>
      </div>
      <button>Create event</button>
    </form>
  );
}
