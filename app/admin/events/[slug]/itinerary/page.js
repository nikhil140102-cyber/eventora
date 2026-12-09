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
import { ITINERARY_TYPES, VENDOR_PICKS, filterActive, filterQuery, forWho, itineraryItems, readFilter } from '@/lib/itinerary.js';
import { eventPeople, personLabel } from '@/lib/eventtools.js';
import { eventFeatures } from '@/lib/features.js';

export const dynamic = 'force-dynamic';
const TYPES = ITINERARY_TYPES;
// Flights, hotels and meals belong to their own modules: while one is off, guests do not see items of that type.
const TYPE_MODULE = { flight: ['flight', 'Flight'], hotel: ['hotel', 'Hotel'], meal: ['meals', 'Meals'] };

export default async function ItineraryTab({ params, searchParams }) {
  const { slug } = await params;
  const sp = await searchParams;
  const { event: e } = await loadAdminEvent(slug, 'itinerary.manage');
  const f = readFilter(sp);
  const q = f.q;
  const features = await eventFeatures(e.id);
  const hiddenType = (t) => (TYPE_MODULE[t] && !features.has(TYPE_MODULE[t][0]) ? TYPE_MODULE[t][1] : '');
  const [items, groups, guests, [{ n: total }]] = await Promise.all([
    itineraryItems(e, f),
    db.rows('select id, name from event_groups where event_id = $1 order by position', [e.id]),
    eventPeople(e.id),
    db.rows('select count(*)::int as n from itinerary_items where event_id = $1', [e.id]),
  ]);
  const filtered = filterActive(f);
  const base = `/admin/events/${e.slug}`;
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
        <form method="get" className="it-filter" style={{ padding: '12px 20px', borderBottom: '1px solid var(--line)', display: 'grid', gap: 12 }}>
          <div className="row" style={{ gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
            <b className="small">Show</b>
            {TYPES.map((t) => <label key={t} className="tog small"><input type="checkbox" name="type" value={t} defaultChecked={f.types.includes(t)} /><i /> {t}</label>)}
          </div>
          <div className="row" style={{ gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
            <label className="small" htmlFor="it-from">From</label><input id="it-from" name="from" type="date" defaultValue={f.from} style={{ width: 'auto' }} />
            <label className="small" htmlFor="it-to">to</label><input id="it-to" name="to" type="date" defaultValue={f.to} style={{ width: 'auto' }} />
            <label className="small" htmlFor="it-for">For</label>
            <select id="it-for" name="for" defaultValue={f.forWho} style={{ width: 'auto' }}>
              <option value="">Anyone</option>
              <option value="everyone">Everyone (items for the whole event)</option>
              <option value="guests">One guest or host (individual items)</option>
              {groups.map((g) => <option key={g.id} value={g.id}>Group: {g.name}</option>)}
            </select>
            <input className="search" name="q" defaultValue={q} placeholder="Guest or host name" aria-label="Search by guest or host name" style={{ maxWidth: 220 }} />
            <button className="secondary small" style={{ marginTop: 0 }}>Apply</button>
            {filtered ? <Link className="btn secondary small" style={{ marginTop: 0 }} href={`${base}/itinerary`}>Clear filters</Link> : null}
          </div>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <span className="muted small">Quick pick for a vendor:</span>
            {VENDOR_PICKS.map((v) => <Link key={v.key} className="chip-link" href={`${base}/itinerary?${filterQuery({ ...f, types: v.types })}`}>{v.label}</Link>)}
            <span style={{ marginLeft: 'auto' }} className="row">
              <span className="muted small">{filtered ? `${items.length} of ${total} ${total === 1 ? 'item' : 'items'}` : `${items.length} ${items.length === 1 ? 'item' : 'items'}`}</span>
              <a className="btn small" style={{ marginTop: 0 }} href={`${base}/itinerary-export?${filterQuery(f, { format: 'xlsx' })}`} download>Download Excel</a>
              <a className="btn secondary small" style={{ marginTop: 0 }} href={`${base}/itinerary-export?${filterQuery(f, { format: 'csv' })}`} download>Download CSV</a>
            </span>
          </div>
          <div className="muted xs">The file holds exactly the items listed below, with the filters above. Items with no start time are left out when you pick dates.</div>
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
        {items.length === 0 ? <div className="empty">{f.q && !f.types.length && !f.from && !f.to && !f.forWho ? `No schedule items for a guest or host named "${f.q}".` : filtered ? 'No schedule items match these filters. Change them or press Clear filters.' : 'No schedule items yet. Press Add an item to create one.'}</div> : null}
      </div>
      <ImportBox event={e} kind="itinerary" />
    </EventFrame>
  );
}
