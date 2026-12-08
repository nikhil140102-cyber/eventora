import Link from 'next/link';
import EventFrame, { Hid, loadAdminEvent } from '@/components/EventFrame.js';
import Act from '@/components/Act.js';
import EntryModal from '@/components/EntryModal.js';
import { Field, Fields } from '@/components/EntryField.js';
import { Badge } from '@/components/ui.js';
import ImportBox from '@/components/ImportBox.js';
import * as S from '@/app/actions/setup.js';
import { db } from '@/lib/db.js';
import { fmt, toInput } from '@/lib/format.js';
import { eventPeople, personLabel } from '@/lib/eventtools.js';
import { eventFeatures } from '@/lib/features.js';

export const dynamic = 'force-dynamic';
const TYPES = ['pickup', 'transfer', 'flight', 'hotel', 'meal', 'session', 'other'];
// Flights, hotels and meals belong to their own modules: while one is off, guests do not see items of that type.
const TYPE_MODULE = { flight: ['flight', 'Flight'], hotel: ['hotel', 'Hotel'], meal: ['meals', 'Meals'] };

export default async function ItineraryTab({ params, searchParams }) {
  const { slug } = await params;
  const sp = await searchParams;
  const { event: e } = await loadAdminEvent(slug, 'itinerary.manage');
  const q = String(sp.q || '').trim();
  const features = await eventFeatures(e.id);
  const hiddenType = (t) => (TYPE_MODULE[t] && !features.has(TYPE_MODULE[t][0]) ? TYPE_MODULE[t][1] : '');
  const [items, groups, guests] = await Promise.all([
    db.rows(
      `select i.*, coalesce(pg.full_name, u.full_name) as guest, pg.side as guest_side, g.name as group_name from itinerary_items i
         left join users u on u.id = i.user_id left join guests pg on pg.id = i.guest_id left join event_groups g on g.id = i.group_id
        where i.event_id = $1 and ($2 = '' or strpos(lower(coalesce(pg.full_name, u.full_name, '')), lower($2)) > 0)
        order by i.starts_at nulls last, i.created_at`,
      [e.id, q]
    ),
    db.rows('select id, name from event_groups where event_id = $1 order by position', [e.id]),
    eventPeople(e.id),
  ]);
  const fieldsFor = (i, pre) => (
    <Fields>
      <Field id={`${pre}-type`} label="Type"><select id={`${pre}-type`} name="type" defaultValue={i?.type || 'pickup'}>{TYPES.filter((t) => !hiddenType(t) || t === i?.type).map((t) => <option key={t}>{t}</option>)}</select></Field>
      <Field id={`${pre}-title`} label="Title"><input id={`${pre}-title`} name="title" required defaultValue={i?.title || ''} placeholder="Airport pickup, Jaipur T2" /></Field>
      <Field id={`${pre}-start`} label="Starts"><input id={`${pre}-start`} name="starts_at" type="datetime-local" defaultValue={i ? toInput(i.starts_at) : ''} /></Field>
      <Field id={`${pre}-end`} label="Ends"><input id={`${pre}-end`} name="ends_at" type="datetime-local" defaultValue={i ? toInput(i.ends_at) : ''} /></Field>
      <Field id={`${pre}-loc`} label="Where"><input id={`${pre}-loc`} name="location" defaultValue={i?.location || ''} /></Field>
      <Field id={`${pre}-notes`} label="Notes"><input id={`${pre}-notes`} name="notes" defaultValue={i?.notes || ''} /></Field>
      {!i ? (
        <>
          <Field id={`${pre}-who`} label="For"><select id={`${pre}-who`} name="who" defaultValue="all"><option value="all">Everyone</option><option value="group">One group</option><option value="guest">One guest or host</option></select></Field>
          <Field id={`${pre}-group`} label="Group (if &quot;One group&quot;)"><select id={`${pre}-group`} name="group_id" defaultValue=""><option value="">–</option>{groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select></Field>
          <Field id={`${pre}-guest`} label="Guest or host (if &quot;One guest or host&quot;)" wide><select id={`${pre}-guest`} name="guest_id" defaultValue=""><option value="">–</option>{guests.map((g) => <option key={g.id} value={g.id}>{personLabel(g)}</option>)}</select></Field>
        </>
      ) : null}
    </Fields>
  );
  const forWho = (i) => (i.user_id || i.guest_id ? `${i.guest || 'One guest'}${i.guest_side === 'host' ? ' (host)' : ''}` : i.group_id ? `Group: ${i.group_name}` : 'Everyone');
  return (
    <EventFrame event={e} tab="itinerary" sp={sp}>
      <div className="card tight">
        <div className="toolbar"><b>Schedule</b><span className="muted small">What guests see in their timeline besides their cab, flight and stay: airport pickups, transfers, meals. Each item is for everyone, one group or one guest or host. Times are IST.</span>
          <span style={{ marginLeft: 'auto' }} className="row">
            <EntryModal title="Add to the schedule" formId="it-add" label="Add an item">
              <form id="it-add" action={S.addItineraryItem}>
                <Hid eventId={e.id} tab="itinerary" />
                {fieldsFor(null, 'it-add')}
              </form>
            </EntryModal>
          </span>
        </div>
        <form className="toolbar" method="get" style={{ marginTop: 0 }}>
          <input className="search" name="q" defaultValue={q} placeholder="Search by guest or host name" aria-label="Search by guest or host name" />
          <button className="secondary small">Search</button>
          {q ? <Link className="btn secondary small" href={`/admin/events/${e.slug}/itinerary`}>Clear</Link> : null}
          <span style={{ marginLeft: 'auto' }} className="muted small">{q ? `${items.length} ${items.length === 1 ? 'item' : 'items'} for "${q}"` : `${items.length} ${items.length === 1 ? 'item' : 'items'}`}</span>
        </form>
        <table className="tbl-pad entry-tbl">
          <thead><tr><th>Type</th><th>Title</th><th>When</th><th>Where</th><th>Notes</th><th>For</th><th className="sticky-act">Actions</th></tr></thead>
          <tbody>
            {items.map((i) => {
              const fid = `i-${i.id}`;
              return (
                <tr key={i.id}>
                  <td><Badge>{i.type}</Badge>{hiddenType(i.type) ? <div className="muted xs">Hidden from guests while {hiddenType(i.type)} is off</div> : null}</td>
                  <td className="wraps" style={{ minWidth: 170 }}><b>{i.title}</b></td>
                  <td className="when">{i.starts_at || i.ends_at ? <>{i.starts_at ? fmt(i.starts_at, e.timezone) : '–'}{i.ends_at ? <span className="sub">to {fmt(i.ends_at, e.timezone)}</span> : null}</> : <span className="muted">–</span>}</td>
                  <td className="wraps">{i.location || <span className="muted">–</span>}</td>
                  <td className="wraps">{i.notes || <span className="muted">–</span>}</td>
                  <td className="wrap muted small">{forWho(i)}</td>
                  <td className="sticky-act"><div className="stack">
                    <EntryModal trigger="edit" title={`Edit: ${i.title}`} formId={fid}>
                      <form id={fid} action={S.updateItineraryItem}><Hid eventId={e.id} tab="itinerary" id={i.id} />{fieldsFor(i, fid)}</form>
                    </EntryModal>
                    <form action={S.deleteItineraryItem}><Hid eventId={e.id} tab="itinerary" id={i.id} /><Act k="remove" /></form>
                  </div></td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {items.length === 0 ? <div className="empty">{q ? `No schedule items for a guest or host named "${q}".` : 'No schedule items yet. Press Add an item to create one.'}</div> : null}
      </div>
      <ImportBox event={e} kind="itinerary" />
    </EventFrame>
  );
}
