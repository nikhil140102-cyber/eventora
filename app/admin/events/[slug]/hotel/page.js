import EventFrame, { Hid, loadAdminEvent } from '@/components/EventFrame.js';
import Act from '@/components/Act.js';
import RowEdit from '@/components/RowEdit.js';
import * as T from '@/app/actions/travel.js';
import { db } from '@/lib/db.js';
import { inr } from '@/lib/money.js';
import { DateField } from '@/components/PlanControls.js';

export const dynamic = 'force-dynamic';

const day = (d) => (d ? new Date(d).toISOString().slice(0, 10) : '');
const num = (v) => (v == null ? '' : String(Number(v)));

// Flights and hotels you are comparing. Pick one of each (one flight per route) so the choice is clear to everyone on the team.
export default async function HotelTab({ params, searchParams }) {
  const { slug } = await params;
  const sp = await searchParams;
  const { event: e } = await loadAdminEvent(slug, 'travel.manage');
  const rows = await db.rows('select * from travel_options where event_id = $1 order by kind desc, leg, position, created_at', [e.id]);
  const flights = rows.filter((r) => r.kind === 'flight');
  const hotels = rows.filter((r) => r.kind === 'hotel');
  const legs = [...new Set(flights.map((f) => f.leg))];
  const cheapest = (list) => list.reduce((m, r) => (r.price != null && (m == null || Number(r.price) < m) ? Number(r.price) : m), null);

  const Row = ({ r, flight }) => {
    const fid = `o-${r.id}`;
    const low = Number(r.price) === cheapest(flight ? flights.filter((f) => f.leg === r.leg) : hotels) && r.price != null;
    return (
      <tr className={r.chosen ? 'picked' : ''}>
        <td style={{ minWidth: 170 }}><input form={fid} name="name" defaultValue={r.name} aria-label={flight ? 'Airline' : 'Hotel'} style={{ fontWeight: 600 }} /></td>
        {flight ? (
          <>
            <td><input form={fid} name="flight_no" defaultValue={r.flight_no} placeholder="AI 887" aria-label="Flight number" style={{ width: 90 }} /></td>
            <td><input form={fid} name="leg" defaultValue={r.leg} placeholder="Delhi to Mumbai" aria-label="Route" /></td>
            <td><DateField form={fid} name="on_date" defaultValue={day(r.on_date)} text="Departs" label="Departure date" /></td>
            <td><input form={fid} name="dep_time" type="time" defaultValue={r.dep_time} aria-label="Departs" /></td>
            <td><DateField form={fid} name="arr_on" defaultValue={day(r.arr_on)} text="Arrives" label="Arrival date" /></td>
            <td><input form={fid} name="arr_time" type="time" defaultValue={r.arr_time} aria-label="Arrives" /></td>
          </>
        ) : (
          <>
            <td style={{ minWidth: 170 }}><input form={fid} name="address" defaultValue={r.address} placeholder="Address" aria-label="Address" /></td>
            <td><DateField form={fid} name="check_in" defaultValue={day(r.check_in)} text="Check-in" label="Check-in" /></td>
            <td><DateField form={fid} name="check_out" defaultValue={day(r.check_out)} text="Check-out" label="Check-out" /></td>
            <td><input form={fid} name="room_type" defaultValue={r.room_type} placeholder="Deluxe twin" aria-label="Room type" /></td>
            <td><input form={fid} name="rooms" type="number" min="1" defaultValue={r.rooms ?? ''} aria-label="Rooms" style={{ width: 70 }} /></td>
            <td style={{ minWidth: 150 }}><input form={fid} name="distance" defaultValue={r.distance} placeholder="2 km from the venue" aria-label="Distance" /></td>
            <td><input form={fid} name="contact" defaultValue={r.contact} placeholder="Phone" aria-label="Hotel contact" /></td>
          </>
        )}
        <td className="num"><input form={fid} name="price" inputMode="decimal" defaultValue={num(r.price)} aria-label="Price" style={{ textAlign: 'right', width: 110 }} /></td>
        <td style={{ minWidth: 150 }}><input form={fid} name="notes" defaultValue={r.notes} aria-label="Notes" /></td>
        <td>{r.chosen ? <span className="chip st-done">Picked</span> : <span className="muted small">{low ? 'Lowest' : ''}</span>}</td>
        <td className="sticky-act"><div className="stack">
          <form id={fid} action={T.updateOption}><Hid eventId={e.id} tab="hotel" id={r.id} /><input type="hidden" name="kind" value={r.kind} /><RowEdit /></form>
          <form action={T.pickOption}><Hid eventId={e.id} tab="hotel" id={r.id} /><Act k={r.chosen ? 'picked' : 'pick'} /></form>
          <form action={T.deleteOption}><Hid eventId={e.id} tab="hotel" id={r.id} /><Act k="remove" /></form>
        </div></td>
      </tr>
    );
  };

  return (
    <EventFrame event={e} tab="hotel" sp={sp}>
      <div className="card tight">
        <div className="toolbar"><b>Flight options</b><span className="muted small">Add each flight you are considering (flight number, departure and arrival), compare the prices, then pick one. Then give it to guests from the Guest travel tab.</span></div>
        <table className="tbl-pad sticky-first">
          <thead><tr><th>Airline</th><th>Flight no.</th><th>Route</th><th>Departs on</th><th>Time</th><th>Arrives on</th><th>Time</th><th className="num">Price</th><th>Notes</th><th></th><th className="sticky-act">Actions</th></tr></thead>
          <tbody>
            {legs.map((leg) => flights.filter((f) => f.leg === leg).map((r) => <Row key={r.id} r={r} flight />))}
          </tbody>
        </table>
        {flights.length === 0 ? <div className="empty">No flights yet.</div> : null}
        <form action={T.addOption} style={{ padding: '0 16px 16px' }}>
          <Hid eventId={e.id} tab="hotel" /><input type="hidden" name="kind" value="flight" />
          <div className="form-grid">
            <div><label htmlFor="f_leg">Route</label><input id="f_leg" name="leg" placeholder="Delhi to Mumbai" list="legs" /><datalist id="legs">{legs.map((l) => <option key={l} value={l} />)}</datalist></div>
            <div><label htmlFor="f_name">Airline</label><input id="f_name" name="name" required placeholder="Air India" /></div>
            <div><label htmlFor="f_no">Flight number</label><input id="f_no" name="flight_no" placeholder="AI 887" /></div>
            <div><label htmlFor="f_date">Departs on</label><input id="f_date" name="on_date" type="date" /></div>
            <div><label htmlFor="f_dep">Departure time</label><input id="f_dep" name="dep_time" type="time" /></div>
            <div><label htmlFor="f_arr_on">Arrives on</label><input id="f_arr_on" name="arr_on" type="date" /></div>
            <div><label htmlFor="f_arr">Arrival time</label><input id="f_arr" name="arr_time" type="time" /></div>
            <div><label htmlFor="f_price">Price (₹)</label><input id="f_price" name="price" inputMode="decimal" placeholder="4750" /></div>
            <div><label htmlFor="f_notes">Notes</label><input id="f_notes" name="notes" /></div>
          </div>
          <button className="small">Add flight</button>
        </form>
      </div>

      <div className="card tight">
        <div className="toolbar"><b>Hotel options</b><span className="muted small">Compare hotels (address, check-in, check-out, room type, distance, price), then pick one. Then give it to guests from the Guest travel tab.</span></div>
        <table className="tbl-pad sticky-first">
          <thead><tr><th>Hotel</th><th>Address</th><th>Check-in</th><th>Check-out</th><th>Room</th><th>Rooms</th><th>Distance</th><th>Contact</th><th className="num">Price</th><th>Notes</th><th></th><th className="sticky-act">Actions</th></tr></thead>
          <tbody>{hotels.map((r) => <Row key={r.id} r={r} />)}</tbody>
        </table>
        {hotels.length === 0 ? <div className="empty">No hotels yet.</div> : null}
        <form action={T.addOption} style={{ padding: '0 16px 16px' }}>
          <Hid eventId={e.id} tab="hotel" /><input type="hidden" name="kind" value="hotel" />
          <div className="form-grid">
            <div><label htmlFor="h_name">Hotel</label><input id="h_name" name="name" required placeholder="Hotel Parle International" /></div>
            <div><label htmlFor="h_addr">Address</label><input id="h_addr" name="address" /></div>
            <div><label htmlFor="h_in">Check-in</label><input id="h_in" name="check_in" type="date" /></div>
            <div><label htmlFor="h_out">Check-out</label><input id="h_out" name="check_out" type="date" /></div>
            <div><label htmlFor="h_room">Room type</label><input id="h_room" name="room_type" placeholder="Deluxe twin" /></div>
            <div><label htmlFor="h_rooms">Rooms</label><input id="h_rooms" name="rooms" type="number" min="1" /></div>
            <div><label htmlFor="h_dist">Distance</label><input id="h_dist" name="distance" placeholder="2 km from the venue" /></div>
            <div><label htmlFor="h_contact">Hotel contact</label><input id="h_contact" name="contact" placeholder="Phone" /></div>
            <div><label htmlFor="h_price">Price per room (₹)</label><input id="h_price" name="price" inputMode="decimal" placeholder="3457" /></div>
            <div><label htmlFor="h_notes">Notes</label><input id="h_notes" name="notes" /></div>
          </div>
          <button className="small">Add hotel</button>
        </form>
      </div>
      <p className="muted small">Total for the picked options is not added to the budget automatically. Record what you actually pay in the Budget tab{flights.length + hotels.length ? ` (cheapest flight ₹${inr(cheapest(flights) ?? 0)}, cheapest hotel ₹${inr(cheapest(hotels) ?? 0)}).` : '.'}</p>
    </EventFrame>
  );
}
