import Link from 'next/link';
import EventFrame, { Hid, loadAdminEvent } from '@/components/EventFrame.js';
import Act from '@/components/Act.js';
import EntryModal from '@/components/EntryModal.js';
import TripEntryModal from '@/components/TripEntryModal.js';
import { Field, Fields } from '@/components/EntryField.js';
import { Badge } from '@/components/ui.js';
import * as S from '@/app/actions/setup.js';
import * as T from '@/app/actions/travel.js';
import { db } from '@/lib/db.js';
import { fmt, toInput } from '@/lib/format.js';
import { eventPeople, personLabel } from '@/lib/eventtools.js';
import { eventFeatures } from '@/lib/features.js';
import FilterBar from '@/components/FilterBar.js';
import BulkBar from '@/components/BulkBar.js';
import { readTripFilter, tripActive, tripItems, tripProviders, tripQuery } from '@/lib/exports.js';
import { BOOKING_STATUS as STATUS, OCCUPANCY, STATUS_LABEL } from '@/lib/bookstatus.js';

export const dynamic = 'force-dynamic';
// [key, singular, heading]
const ALL_VIEWS = [['cab', 'cab', 'Cab'], ['flight', 'flight', 'Flight'], ['hotel', 'stay', 'Stay and hotel']];
const KIND_NOTE = { cab: 'Pick-up and drop, with optional driver details.', flight: 'Airline, PNR, departure and arrival.', hotel: 'Hotel, check-in and check-out.', meals: 'A meal for the whole event: time, place and menu.' };
const KIND_NAME = { cab: 'Cab', flight: 'Flight', hotel: 'Stay and hotel' };

const COPY = {
  all: { provider: 'Provider', pPh: 'Provider', ref: 'Reference', rPh: 'Booking no.', from: 'From', to: 'To', details: 'Details', dPh: 'Details' },
  other: { provider: 'Provider', pPh: 'Provider', ref: 'Reference', rPh: 'Booking no.', from: 'From', to: 'To', details: 'Details', dPh: 'Details' },
  cab: { provider: 'Cab company', pPh: 'Cab company or driver', ref: 'Booking no.', rPh: 'Booking no.', from: 'Pick-up time', to: 'Drop time (optional)', details: 'Notes', dPh: 'Luggage, flight to meet, special request...' },
  flight: { provider: 'Airline', pPh: 'Airline', ref: 'PNR', rPh: 'PNR / booking no.', from: 'Departure', to: 'Arrival', details: 'Flight no., seat...', dPh: 'Flight no., seat, baggage...' },
  hotel: { provider: 'Hotel', pPh: 'Hotel name', ref: 'Booking reference', rPh: 'Booking no.', from: 'Check-in', to: 'Check-out', details: 'Address, room type...', dPh: 'Hotel address, room type, meal plan...' },
};

export default async function TravelTab({ params, searchParams }) {
  const { slug } = await params;
  const sp = await searchParams;
  const { event: e } = await loadAdminEvent(slug, 'travel.manage');
  const on = await eventFeatures(e.id);
  const VIEWS = ALL_VIEWS.filter(([k]) => on.has(k)).length ? ALL_VIEWS.filter(([k]) => on.has(k)) : ALL_VIEWS; // none on: the frame sends you to Setup
  // "All" lists every cab, flight and stay entry together. It is offered when at least two of the three are switched on.
  const hasAll = VIEWS.length > 1;
  const isAll0 = hasAll && sp.view === 'all';
  const view = isAll0 ? 'all' : VIEWS.some(([k]) => k === sp.view) ? sp.view : VIEWS[0][0];
  const f = readTripFilter(sp);
  const filtered = tripActive(f);
  const [mine, [{ n: total }], providers, other, guests, options] = await Promise.all([
    tripItems(e, view, f, 'person'),
    db.rows('select count(*)::int as n from travel_bookings where event_id = $1 and kind = any($2::text[])', [e.id, view === 'all' ? ['cab', 'flight', 'hotel'] : [view]]),
    tripProviders(e, view),
    view === 'cab' && !filtered ? db.rows(`select b.*, coalesce(g.full_name, u.full_name) as full_name, coalesce(g.email, u.email) as email, g.side from travel_bookings b left join users u on u.id = b.user_id left join guests g on g.id = b.guest_id where b.event_id = $1 and b.kind = 'other' order by lower(coalesce(g.full_name, u.full_name)), b.starts_at nulls last`, [e.id]) : [],
    eventPeople(e.id),
    db.rows('select id, kind, leg, name, flight_no, on_date, check_in, chosen from travel_options where event_id = $1 order by kind desc, chosen desc, leg, position', [e.id]),
  ]);
  const c = COPY[view];
  const isAll = view === 'all';
  const label = isAll ? ['all', 'all', 'All bookings'] : VIEWS.find(([k]) => k === view);
  const isCab = view === 'cab';
  const optsForView = options.filter((o) => o.kind === view);
  const base = `/admin/events/${e.slug}`;
  const noun = (n) => (isAll ? (n === 1 ? 'booking' : 'bookings') : view === 'hotel' ? (n === 1 ? 'stay' : 'stays') : n === 1 ? view : `${view}s`);

  // The fields of an add / edit pop-up. b is the booking being edited (none when adding); pre keeps every label/input id unique on the page.
  const fieldsFor = (k, b, pre) => {
    const cp = COPY[k] || COPY.cab;
    return (
      <Fields>
        {!b ? (
          <Field id={`${pre}-guest`} label="Guest or host" wide>
            <select id={`${pre}-guest`} name="guest_id" required defaultValue=""><option value="" disabled>Choose a guest or host</option>{guests.map((g) => <option key={g.id} value={g.id}>{personLabel(g)}</option>)}</select>
          </Field>
        ) : null}
        <Field id={`${pre}-provider`} label={cp.provider}><input id={`${pre}-provider`} name="provider" defaultValue={b?.provider || ''} placeholder={cp.pPh} /></Field>
        <Field id={`${pre}-ref`} label={cp.ref}><input id={`${pre}-ref`} name="reference" defaultValue={b?.reference || ''} placeholder={cp.rPh} /></Field>
        <Field id={`${pre}-from`} label={cp.from}><input id={`${pre}-from`} name="starts_at" type="datetime-local" defaultValue={b ? toInput(b.starts_at) : ''} /></Field>
        <Field id={`${pre}-to`} label={cp.to}><input id={`${pre}-to`} name="ends_at" type="datetime-local" defaultValue={b ? toInput(b.ends_at) : ''} /></Field>
        {k === 'flight' ? (
          <>
            <Field id={`${pre}-fc`} label="From city (boarding)"><input id={`${pre}-fc`} name="from_place" defaultValue={b?.from_place || ''} placeholder="Delhi" /></Field>
            <Field id={`${pre}-tc`} label="To city (arrival)"><input id={`${pre}-tc`} name="to_place" defaultValue={b?.to_place || ''} placeholder="Mumbai" /></Field>
          </>
        ) : null}
        {k === 'hotel' ? (
          <Field id={`${pre}-occ`} label="Occupancy"><select id={`${pre}-occ`} name="occupancy" defaultValue={b?.occupancy || ''}><option value="">Not set</option>{OCCUPANCY.map((o) => <option key={o}>{o}</option>)}</select></Field>
        ) : null}
        {k === 'cab' ? (
          <>
            <Field id={`${pre}-fp`} label="Pick up from"><input id={`${pre}-fp`} name="from_place" defaultValue={b?.from_place || ''} placeholder="Airport, hotel..." /></Field>
            <Field id={`${pre}-tp`} label="Drop at"><input id={`${pre}-tp`} name="to_place" defaultValue={b?.to_place || ''} placeholder="Venue, hotel..." /></Field>
            <Field id={`${pre}-dn`} label="Driver name (optional)"><input id={`${pre}-dn`} name="driver_name" defaultValue={b?.driver_name || ''} /></Field>
            <Field id={`${pre}-dp`} label="Driver phone (optional)"><input id={`${pre}-dp`} name="driver_phone" defaultValue={b?.driver_phone || ''} inputMode="tel" /></Field>
            <Field id={`${pre}-vn`} label="Vehicle number (optional)"><input id={`${pre}-vn`} name="vehicle_no" defaultValue={b?.vehicle_no || ''} placeholder="RJ14 AB 1234" /></Field>
          </>
        ) : null}
        <Field id={`${pre}-status`} label="Status"><select id={`${pre}-status`} name="status" defaultValue={b?.status || 'booked'}>{STATUS.map((st) => <option key={st} value={st}>{STATUS_LABEL[st]}</option>)}</select></Field>
        <Field id={`${pre}-details`} label={cp.details} wide><textarea id={`${pre}-details`} name="details" defaultValue={b?.details || ''} style={{ minHeight: 70 }} placeholder={cp.dPh} /></Field>
      </Fields>
    );
  };

  const person = (b) => <><b>{b.full_name || b.email}</b>{b.side === 'host' ? <span className="muted small"> · host</span> : null}<span className="sub">{b.email}</span></>;
  const when = (b) => (b.starts_at || b.ends_at ? <>{b.starts_at ? fmt(b.starts_at, e.timezone) : '–'}{b.ends_at ? <span className="sub">to {fmt(b.ends_at, e.timezone)}</span> : null}</> : <span className="muted">–</span>);

  const table = (list, k) => {
    const cp = COPY[k] || COPY.flight;
    return (
      <table className="tbl-pad entry-tbl">
        <thead><tr>
          <th>Guest / host</th><th>{cp.provider}</th>
          {k === 'cab' ? <><th>Route</th><th>{cp.from}</th><th>Driver</th></> : <>{k === 'flight' ? <><th>From city</th><th>To city</th></> : null}{k === 'hotel' ? <th>Occupancy</th> : null}<th>{cp.details.replace('...', '')}</th><th>{cp.from}</th><th>{cp.to}</th></>}
          <th>Status</th><th className="sticky-act">Actions</th>
        </tr></thead>
        <tbody>
          {list.map((b) => {
            const fid = `b-${b.id}`;
            return (
              <tr key={b.id}>
                <td style={{ minWidth: 150 }}><input type="checkbox" name="ids" value={b.id} form="bulk-travel" className="bulk-pick" aria-label={`Select ${b.full_name || b.email}`} style={{ marginRight: 8, verticalAlign: 'middle' }} />{person(b)}</td>
                <td>{b.provider || <span className="muted">–</span>}{b.reference ? <span className="sub">{k === 'flight' ? 'PNR ' : ''}{b.reference}</span> : null}</td>
                {k === 'cab' ? (
                  <>
                    <td className="wraps">{b.from_place || b.to_place ? <>{b.from_place || '–'}<span className="sub">to {b.to_place || '–'}</span></> : <span className="muted">–</span>}</td>
                    <td className="when">{when(b)}</td>
                    <td className="wraps">{b.driver_name || b.driver_phone || b.vehicle_no ? <>{b.driver_name || '–'}{b.driver_phone ? <span className="sub">{b.driver_phone}</span> : null}{b.vehicle_no ? <span className="sub">{b.vehicle_no}</span> : null}</> : <span className="muted">Not assigned</span>}</td>
                  </>
                ) : (
                  <>
                    {k === 'flight' ? <><td>{b.from_place || <span className="muted">–</span>}</td><td>{b.to_place || <span className="muted">–</span>}</td></> : null}
                    {k === 'hotel' ? <td>{b.occupancy || <span className="muted">–</span>}</td> : null}
                    <td className="wraps">{b.details || <span className="muted">–</span>}</td>
                    <td className="when">{b.starts_at ? fmt(b.starts_at, e.timezone) : <span className="muted">–</span>}</td>
                    <td className="when">{b.ends_at ? fmt(b.ends_at, e.timezone) : <span className="muted">–</span>}</td>
                  </>
                )}
                {k === 'cab' && b.details ? null : null}
                <td><Badge>{b.status}</Badge></td>
                <td className="sticky-act"><div className="stack">
                  <EntryModal trigger="edit" title={`Edit: ${b.full_name || b.email}`} formId={fid}>
                    <form id={fid} action={S.updateBooking}>
                      <Hid eventId={e.id} tab="travel" id={b.id} extra={{ view }} />
                      <input type="hidden" name="kind" value={b.kind} />
                      {fieldsFor(k, b, fid)}
                    </form>
                  </EntryModal>
                  <form action={S.deleteBooking}><Hid eventId={e.id} tab="travel" id={b.id} extra={{ view }} /><Act k="remove" /></form>
                </div></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    );
  };

  // The All button: every cab, flight and stay entry in one list, with its type. Each row opens the same edit window as its own page.
  const detailOf = (b) => (b.kind === 'hotel' ? [b.occupancy ? `${b.occupancy} occupancy` : '', b.details].filter(Boolean).join(' · ') : [b.from_place || b.to_place ? `${b.from_place || '–'} to ${b.to_place || '–'}` : '', b.kind === 'cab' ? '' : b.details].filter(Boolean).join(' · '));
  const tableAll = (list) => (
    <table className="tbl-pad entry-tbl">
      <thead><tr><th>Guest / host</th><th>Type</th><th>Provider</th><th>Details</th><th>From</th><th>To</th><th>Status</th><th className="sticky-act">Actions</th></tr></thead>
      <tbody>
        {list.map((b) => {
          const fid = `b-${b.id}`;
          return (
            <tr key={b.id}>
              <td style={{ minWidth: 150 }}><input type="checkbox" name="ids" value={b.id} form="bulk-travel" className="bulk-pick" aria-label={`Select ${b.full_name || b.email}`} style={{ marginRight: 8, verticalAlign: 'middle' }} />{person(b)}</td>
              <td>{KIND_NAME[b.kind] || b.kind}</td>
              <td>{b.provider || <span className="muted">–</span>}{b.reference ? <span className="sub">{b.kind === 'flight' ? 'PNR ' : ''}{b.reference}</span> : null}</td>
              <td className="wraps">{detailOf(b) || <span className="muted">–</span>}</td>
              <td className="when">{b.starts_at ? fmt(b.starts_at, e.timezone) : <span className="muted">–</span>}</td>
              <td className="when">{b.ends_at ? fmt(b.ends_at, e.timezone) : <span className="muted">–</span>}</td>
              <td><Badge>{b.status}</Badge></td>
              <td className="sticky-act"><div className="stack">
                <EntryModal trigger="edit" title={`Edit: ${b.full_name || b.email}`} formId={fid}>
                  <form id={fid} action={S.updateBooking}>
                    <Hid eventId={e.id} tab="travel" id={b.id} extra={{ view }} />
                    <input type="hidden" name="kind" value={b.kind} />
                    {fieldsFor(b.kind, b, fid)}
                  </form>
                </EntryModal>
                <form action={S.deleteBooking}><Hid eventId={e.id} tab="travel" id={b.id} extra={{ view }} /><Act k="remove" /></form>
              </div></td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );

  return (
    <EventFrame event={e} tab="travel" sp={sp}>
      <div className="card tight">
        <div className="toolbar"><b>{label[2]}</b><span className="muted small">{isAll
          ? 'Every cab, flight and stay entry for your guests and hosts in one list. Use the Cab, Flight and Stay and hotel buttons above to see one kind at a time.'
          : isCab
          ? 'Cab pick-ups and drops for each guest or host. Driver name, phone and vehicle number are optional; add them once the driver is assigned and the guest sees them in their itinerary.'
          : 'What you handle for each guest or host. If something changes, set the status to changed or delayed and edit it; the guest sees the update in their itinerary.'}</span>
          <span style={{ marginLeft: 'auto' }} className="row">
            {isCab || isAll ? null : <Link className="btn secondary small" href={`${base}/hotel`}>Compare {view === 'flight' ? 'flight' : 'hotel'} options</Link>}
            <TripEntryModal
              action={S.addTripEntries} eventId={e.id} view={view} initial={isAll ? undefined : view}
              people={guests.map((g) => ({ id: g.id, label: personLabel(g) }))}
              kinds={[...VIEWS.map(([k, , heading]) => ({ key: k, label: heading, note: KIND_NOTE[k] })), ...(on.has('meals') ? [{ key: 'meals', label: 'Meals', note: KIND_NOTE.meals }] : [])]}
              copy={{ cab: COPY.cab, flight: COPY.flight, hotel: COPY.hotel }} statuses={STATUS}
            />
          </span>
        </div>
        <FilterBar
          idp="tf" hidden={{ view }} active={filtered} clearHref={`${base}/travel?view=${view}`}
          checks={{ label: 'Status', name: 'status', options: STATUS.map((v) => ({ value: v, label: STATUS_LABEL[v] })), selected: f.statuses }}
          fields={[
            { kind: 'date', name: 'from', label: 'From', value: f.from },
            { kind: 'date', name: 'to', label: 'to', value: f.to },
            { kind: 'select', name: 'side', label: 'Who', value: f.side, options: [{ value: '', label: 'Guests and hosts' }, { value: 'guest', label: 'Guests only' }, { value: 'host', label: 'Hosts only' }] },
            { kind: 'select', name: 'provider', label: c.provider, value: f.provider, options: [{ value: '', label: 'Any' }, ...[...new Set([...providers, ...(f.provider && !providers.some((p) => p.toLowerCase() === f.provider.toLowerCase()) ? [f.provider] : [])])].map((p) => ({ value: p, label: p }))] },
            { kind: 'text', name: 'q', label: 'Search by guest or host name', value: f.q, placeholder: 'Guest or host name' },
          ]}
          picks={[
            { label: 'Without cancelled', href: `${base}/travel?${tripQuery({ ...f, statuses: ['booked', 'not_booked', 'changed', 'delayed'] }, { view })}` },
            ...providers.slice(0, 6).map((p) => ({ label: p, href: `${base}/travel?${tripQuery({ ...f, provider: p }, { view })}` })),
          ]}
          count={`${filtered ? `${mine.length} of ${total}` : mine.length} ${noun(filtered ? total : mine.length)}`}
          downloads={isAll ? [{ label: 'Full itinerary (Excel)', href: `${base}/itinerary-export?section=all&format=xlsx`, primary: true }] : [
            { label: 'Download Excel', href: `${base}/itinerary-export?${tripQuery(f, { section: view, format: 'xlsx' })}`, primary: true },
            { label: 'Download CSV', href: `${base}/itinerary-export?${tripQuery(f, { section: view, format: 'csv' })}` },
            { label: 'Full itinerary (Excel)', href: `${base}/itinerary-export?section=all&format=xlsx` },
          ]}
          note={isAll ? 'The full itinerary file has every part as its own sheet. Open Cab, Flight or Stay and hotel to download one kind with these filters.' : `The file holds exactly the ${noun(2)} listed below, with the filters above. Dates are the ${isCab ? 'pick-up day' : view === 'flight' ? 'departure day' : 'check-in day'}; entries with no time are left out when you pick dates. The full itinerary file has every part as its own sheet.`}
        />
        {mine.length || other.length ? (
          <BulkBar formId="bulk-travel" action={S.bulkUpdateBookings} noun="entry" nounMany="entries" title="Edit many at once">
            <Hid eventId={e.id} tab="travel" extra={{ view }} />
            <label>Status
              <select name="status" defaultValue=""><option value="">No change</option>{STATUS.map((st) => <option key={st} value={st}>{STATUS_LABEL[st]}</option>)}</select></label>
            <label>{isAll ? 'Provider' : c.provider}<input name="provider" placeholder="No change" maxLength={120} /></label>
            {view === 'hotel' || isAll ? (
              <label>Occupancy (stays only)
                <select name="occupancy" defaultValue=""><option value="">No change</option>{OCCUPANCY.map((o) => <option key={o}>{o}</option>)}<option value="clear">Not set</option></select></label>
            ) : null}
          </BulkBar>
        ) : null}
        {isAll ? tableAll(mine) : table(mine, view)}
        {mine.length === 0 ? <div className="empty">{filtered ? `No ${noun(2)} match these filters. Change them or press Clear filters.` : `No ${noun(2)} yet. Press Add to create one.`}</div> : null}
      </div>

      {other.length ? (
        <div className="card tight">
          <div className="toolbar"><b>Other bookings</b><span className="muted small">Older bookings of another kind.</span></div>
          {table(other, 'other')}
        </div>
      ) : null}

      {!isCab && optsForView.length && guests.length ? (
        <form action={T.assignOption} className="card">
          <h2>Give a {view} to guests</h2>
          <p className="muted small">Pick one of the options from the Flight &amp; hotel options page and tick the guests who take it. Their details are filled in for you; you can edit each booking above afterwards.</p>
          <Hid eventId={e.id} tab="travel" />
          <label htmlFor="as_opt">Option</label>
          <select id="as_opt" name="option_id" required defaultValue="">
            <option value="" disabled>Choose a {view}</option>
            {optsForView.map((o) => <option key={o.id} value={o.id}>{o.kind === 'flight' ? 'Flight' : 'Hotel'}: {o.name}{o.flight_no ? ` ${o.flight_no}` : ''}{o.leg ? ` (${o.leg})` : ''}{o.chosen ? ' - picked' : ''}</option>)}
          </select>
          <label>Guests</label>
          <div className="pick-list">{guests.map((g) => <label key={g.id} className="tog-row"><input type="checkbox" name="guest_id" value={g.id} /> {personLabel(g)}</label>)}</div>
          <button>Add to the chosen guests</button>
        </form>
      ) : null}

      <p className="muted small">Delay notifications by email or WhatsApp come in a later phase. For now use the Email tab and the &quot;itinerary update&quot; sample to tell guests to check their page.</p>
    </EventFrame>
  );
}
