import EventFrame, { Hid, loadAdminEvent } from '@/components/EventFrame.js';
import Act from '@/components/Act.js';
import RowEdit from '@/components/RowEdit.js';
import CabTools from '@/components/CabTools.js';
import * as T from '@/app/actions/travel.js';
import { db } from '@/lib/db.js';
import { inr } from '@/lib/money.js';
import { DateField } from '@/components/PlanControls.js';

export const dynamic = 'force-dynamic';

const day = (d) => (d ? new Date(d).toISOString().slice(0, 10) : '');
const num = (v) => (v == null ? '' : String(Number(v)));

// The cab list that goes to the vendor, and what each cab vendor quoted.
export default async function CabTab({ params, searchParams }) {
  const { slug } = await params;
  const sp = await searchParams;
  const { event: e } = await loadAdminEvent(slug, 'travel.manage');
  const [onList, others, quotes] = await Promise.all([
    db.rows('select id, full_name, phone, pickup_address, drop_address, cab_remarks from guests where event_id = $1 and needs_cab order by full_name', [e.id]),
    db.rows('select id, full_name from guests where event_id = $1 and not needs_cab order by full_name limit 400', [e.id]),
    db.rows('select q.*, u.full_name as vendor_name from cab_quotes q left join users u on u.id = q.vendor_user_id where q.event_id = $1 order by q.price nulls last, q.created_at', [e.id]),
  ]);
  const text = ['No.\tName\tContact\tPick-up\tDrop\tRemarks'].concat(onList.map((g, i) => [i + 1, g.full_name, g.phone, g.pickup_address, g.drop_address, g.cab_remarks].join('\t'))).join('\n');
  const lowest = quotes.reduce((m, q) => (q.price != null && (m == null || Number(q.price) < m) ? Number(q.price) : m), null);

  return (
    <EventFrame event={e} tab="cab" sp={sp}>
      <div className="card tight print-area">
        <div className="toolbar"><b>Cab list for the vendor</b><span className="muted small">{onList.length} {onList.length === 1 ? 'guest needs' : 'guests need'} a cab. Send this list to the vendor; guests are added here or by ticking &ldquo;Cab&rdquo; on the Guests tab.</span>{onList.length ? <CabTools text={text} csvHref={`/admin/events/${e.slug}/cab-list`} /> : null}</div>
        <table className="tbl-pad sticky-first">
          <thead><tr><th>No.</th><th>Name</th><th>Contact number</th><th>Pick-up address</th><th>Drop address</th><th>Remarks</th><th className="sticky-act no-print">Actions</th></tr></thead>
          <tbody>
            {onList.map((g, i) => {
              const fid = `c-${g.id}`;
              return (
                <tr key={g.id}>
                  <td className="muted">{i + 1}</td>
                  <td style={{ minWidth: 150 }}><b>{g.full_name}</b></td>
                  <td><input form={fid} name="phone" defaultValue={g.phone} aria-label="Contact number" style={{ minWidth: 130 }} /></td>
                  <td style={{ minWidth: 200 }}><input form={fid} name="pickup_address" defaultValue={g.pickup_address} aria-label="Pick-up address" /></td>
                  <td style={{ minWidth: 200 }}><input form={fid} name="drop_address" defaultValue={g.drop_address} aria-label="Drop address" /></td>
                  <td style={{ minWidth: 160 }}><input form={fid} name="cab_remarks" defaultValue={g.cab_remarks} aria-label="Remarks" /></td>
                  <td className="sticky-act no-print"><div className="stack">
                    <form id={fid} action={T.saveCabGuest}><Hid eventId={e.id} tab="cab" id={g.id} /><RowEdit /></form>
                    <form action={T.removeFromCabList}><Hid eventId={e.id} tab="cab" id={g.id} /><Act k="remove" /></form>
                  </div></td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {onList.length === 0 ? <div className="empty">Nobody needs a cab yet.</div> : null}
        <form action={T.addToCabList} className="no-print" style={{ padding: '0 16px 16px' }}>
          <Hid eventId={e.id} tab="cab" />
          <div className="form-grid">
            <div><label htmlFor="cg">Guest</label><select id="cg" name="guest_id" required defaultValue=""><option value="" disabled>Choose a guest</option>{others.map((g) => <option key={g.id} value={g.id}>{g.full_name}</option>)}</select></div>
            <div><label htmlFor="cp">Pick-up address</label><input id="cp" name="pickup_address" /></div>
            <div><label htmlFor="cd">Drop address</label><input id="cd" name="drop_address" /></div>
            <div><label htmlFor="cr">Remarks</label><input id="cr" name="cab_remarks" /></div>
          </div>
          <button className="small" disabled={others.length === 0}>Add to the cab list</button>
        </form>
      </div>

      <div className="card tight no-print">
        <div className="toolbar"><b>Cab vendor quotes</b><span className="muted small">Compare what each vendor quoted (lowest price first) and pick one. A vendor with a login can add their own quote here.</span></div>
        <table className="tbl-pad sticky-first">
          <thead><tr><th>Company</th><th>Contact</th><th>Cab type</th><th className="num">Hours</th><th className="num">KM</th><th className="num">Price</th><th className="num">Extra hour</th><th className="num">Extra km</th><th className="num">Toll &amp; parking</th><th className="num">Night charge</th><th>Availability</th><th>Book before</th><th>Remarks</th><th className="sticky-act">Actions</th></tr></thead>
          <tbody>
            {quotes.map((q) => {
              const fid = `q-${q.id}`;
              const money = (n, w = 92) => <input form={fid} name={n} inputMode="decimal" defaultValue={num(q[n])} aria-label={n} style={{ textAlign: 'right', width: w }} />;
              return (
                <tr key={q.id} className={q.chosen ? 'picked' : ''}>
                  <td style={{ minWidth: 150 }}><input form={fid} name="company" defaultValue={q.company} aria-label="Company" style={{ fontWeight: 600 }} />{q.vendor_user_id ? <div className="muted small">Added by {q.vendor_name || 'the vendor'}</div> : null}{q.chosen ? <span className="chip st-done">Picked</span> : lowest != null && Number(q.price) === lowest ? <span className="chip">Lowest</span> : null}</td>
                  <td style={{ minWidth: 140 }}><input form={fid} name="contact_name" defaultValue={q.contact_name} aria-label="Contact name" placeholder="Name" /><input form={fid} name="contact_phone" defaultValue={q.contact_phone} aria-label="Contact phone" placeholder="Phone" style={{ marginTop: 4 }} /></td>
                  <td><input form={fid} name="cab_type" defaultValue={q.cab_type} aria-label="Cab type" style={{ minWidth: 110 }} /></td>
                  <td className="num">{money('hours', 70)}</td><td className="num">{money('km', 78)}</td><td className="num">{money('price', 100)}</td>
                  <td className="num">{money('extra_hour_price', 84)}</td><td className="num">{money('extra_km_price', 84)}</td><td className="num">{money('toll_parking', 92)}</td><td className="num">{money('night_charge', 92)}</td>
                  <td><input form={fid} name="availability" defaultValue={q.availability} aria-label="Availability" style={{ minWidth: 110 }} /></td>
                  <td><DateField form={fid} name="book_before" defaultValue={day(q.book_before)} text="Book before" label="Book before" /></td>
                  <td style={{ minWidth: 150 }}><input form={fid} name="remarks" defaultValue={q.remarks} aria-label="Remarks" /></td>
                  <td className="sticky-act"><div className="stack">
                    <form id={fid} action={T.updateQuote}><Hid eventId={e.id} tab="cab" id={q.id} /><RowEdit /></form>
                    <form action={T.pickQuote}><Hid eventId={e.id} tab="cab" id={q.id} /><Act k={q.chosen ? 'picked' : 'pick'} /></form>
                    <form action={T.deleteQuote}><Hid eventId={e.id} tab="cab" id={q.id} /><Act k="remove" /></form>
                  </div></td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {quotes.length === 0 ? <div className="empty">No quotes yet.</div> : null}
        <form action={T.addQuote} style={{ padding: '0 16px 16px' }}>
          <Hid eventId={e.id} tab="cab" />
          <div className="form-grid">
            <div><label htmlFor="q_company">Company</label><input id="q_company" name="company" /></div>
            <div><label htmlFor="q_cn">Contact name</label><input id="q_cn" name="contact_name" /></div>
            <div><label htmlFor="q_cp">Contact number</label><input id="q_cp" name="contact_phone" /></div>
            <div><label htmlFor="q_type">Cab type</label><input id="q_type" name="cab_type" placeholder="Innova Crysta" /></div>
            <div><label htmlFor="q_hours">Hours</label><input id="q_hours" name="hours" inputMode="decimal" /></div>
            <div><label htmlFor="q_km">KM</label><input id="q_km" name="km" inputMode="decimal" /></div>
            <div><label htmlFor="q_price">Price (₹)</label><input id="q_price" name="price" inputMode="decimal" /></div>
            <div><label htmlFor="q_eh">Extra hour (₹)</label><input id="q_eh" name="extra_hour_price" inputMode="decimal" /></div>
            <div><label htmlFor="q_ek">Extra km (₹)</label><input id="q_ek" name="extra_km_price" inputMode="decimal" /></div>
            <div><label htmlFor="q_toll">Toll and parking (₹)</label><input id="q_toll" name="toll_parking" inputMode="decimal" /></div>
            <div><label htmlFor="q_night">Night charge (₹)</label><input id="q_night" name="night_charge" inputMode="decimal" /></div>
            <div><label htmlFor="q_av">Availability</label><input id="q_av" name="availability" /></div>
            <div><label htmlFor="q_bb">Book before</label><input id="q_bb" name="book_before" type="date" /></div>
            <div><label htmlFor="q_rem">Remarks</label><input id="q_rem" name="remarks" /></div>
          </div>
          <button className="small">Add quote</button>
        </form>
      </div>
      {lowest != null ? <p className="muted small no-print">Lowest quoted price: ₹{inr(lowest)}. The price is not added to the budget automatically; record what you pay in the Budget tab.</p> : null}
    </EventFrame>
  );
}
