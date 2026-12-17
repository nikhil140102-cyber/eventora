import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import Dash from '@/components/Dash.js';
import Act from '@/components/Act.js';
import { Alert, Badge, PageHead } from '@/components/ui.js';
import { requireUser } from '@/lib/auth.js';
import { can } from '@/lib/permissions.js';
import { db } from '@/lib/db.js';
import { eventFeatures } from '@/lib/features.js';
import { fmt, whereText } from '@/lib/format.js';
import * as T from '@/app/actions/travel.js';

export const dynamic = 'force-dynamic';

const day = (d) => (d ? new Date(d).toISOString().slice(0, 10) : '');
const num = (v) => (v == null ? '' : String(Number(v)));

// What a cab or hotel vendor sees for an event: only the lists they need (name, phone and addresses), nothing else about the guests,
// and a form for their own quote. Nothing on this page is editable except the vendor's own quote.
export default async function VendorEvent({ params, searchParams }) {
  const { slug } = await params;
  const sp = await searchParams;
  const user = await requireUser();
  const event = await db.one('select id, slug, title, status, starts_at, ends_at, venue, timezone, format, online_url from events where slug = $1 and deleted_at is null', [slug]);
  if (!event) notFound();
  if (!(await can(user.id, 'vendor.view', event.id))) redirect('/forbidden');
  const features = await eventFeatures(event.id);
  const [cabs, stays, mine] = await Promise.all([
    features.has('cab') ? db.rows('select full_name, phone, pickup_address, drop_address, cab_remarks from guests where event_id = $1 and needs_cab order by full_name', [event.id]) : [],
    features.has('travel') ? db.rows(`select coalesce(g.full_name, u.full_name) as full_name, b.provider, b.details, b.starts_at, b.ends_at from travel_bookings b left join users u on u.id = b.user_id left join guests g on g.id = b.guest_id where b.event_id = $1 and b.kind = 'hotel' and b.status <> 'cancelled' order by b.starts_at nulls last, 1`, [event.id]) : [],
    db.rows('select * from cab_quotes where event_id = $1 and vendor_user_id = $2 order by created_at', [event.id, user.id]),
  ]);

  const QuoteFields = ({ q }) => (
    <div className="form-grid">
      <div><label>Company</label><input name="company" defaultValue={q?.company || ''} /></div>
      <div><label>Contact name</label><input name="contact_name" defaultValue={q?.contact_name || ''} /></div>
      <div><label>Contact number</label><input name="contact_phone" defaultValue={q?.contact_phone || ''} /></div>
      <div><label>Cab type</label><input name="cab_type" defaultValue={q?.cab_type || ''} placeholder="Innova Crysta" required /></div>
      <div><label>Hours</label><input name="hours" inputMode="decimal" defaultValue={num(q?.hours)} /></div>
      <div><label>KM</label><input name="km" inputMode="decimal" defaultValue={num(q?.km)} /></div>
      <div><label>Price (₹)</label><input name="price" inputMode="decimal" defaultValue={num(q?.price)} required /></div>
      <div><label>Extra hour (₹)</label><input name="extra_hour_price" inputMode="decimal" defaultValue={num(q?.extra_hour_price)} /></div>
      <div><label>Extra km (₹)</label><input name="extra_km_price" inputMode="decimal" defaultValue={num(q?.extra_km_price)} /></div>
      <div><label>Toll and parking (₹)</label><input name="toll_parking" inputMode="decimal" defaultValue={num(q?.toll_parking)} /></div>
      <div><label>Night charge (₹)</label><input name="night_charge" inputMode="decimal" defaultValue={num(q?.night_charge)} /></div>
      <div><label>Availability</label><input name="availability" defaultValue={q?.availability || ''} /></div>
      <div><label>Remarks</label><input name="remarks" defaultValue={q?.remarks || ''} /></div>
    </div>
  );

  return (
    <Dash active={`event:${event.slug}`}>
      <PageHead crumb={<><Link href="/vendor">Your events</Link> / {event.title}</>} title={<>{event.title} <Badge>{event.status}</Badge></>} sub={`${fmt(event.starts_at, event.timezone) || 'Date to be announced'} · ${whereText(event)}`} />
      <Alert error={sp.error} notice={sp.notice} />

      {features.has('cab') ? (
        <div className="card tight print-area">
          <div className="toolbar"><b>Cab list</b><span className="muted small">{cabs.length} {cabs.length === 1 ? 'guest needs' : 'guests need'} a cab.</span></div>
          <table className="tbl-pad"><thead><tr><th>No.</th><th>Name</th><th>Contact number</th><th>Pick-up</th><th>Drop</th><th>Remarks</th></tr></thead>
            <tbody>{cabs.map((g, i) => <tr key={i}><td className="muted">{i + 1}</td><td><b>{g.full_name}</b></td><td>{g.phone}</td><td>{g.pickup_address}</td><td>{g.drop_address}</td><td>{g.cab_remarks}</td></tr>)}</tbody></table>
          {cabs.length === 0 ? <div className="empty">No guests on the cab list yet.</div> : null}
        </div>
      ) : null}

      {features.has('travel') ? (
        <div className="card tight">
          <div className="toolbar"><b>Hotel stays</b><span className="muted small">Guests with a hotel booking, and their dates.</span></div>
          <table className="tbl-pad"><thead><tr><th>Guest</th><th>Hotel</th><th>Check-in</th><th>Check-out</th><th>Details</th></tr></thead>
            <tbody>{stays.map((s, i) => <tr key={i}><td><b>{s.full_name}</b></td><td>{s.provider}</td><td>{fmt(s.starts_at, event.timezone)}</td><td>{fmt(s.ends_at, event.timezone)}</td><td>{s.details}</td></tr>)}</tbody></table>
          {stays.length === 0 ? <div className="empty">No hotel bookings yet.</div> : null}
        </div>
      ) : null}

      {features.has('cab') ? (
        <>
          {mine.map((q) => (
            <div key={q.id} className="card">
              <h2>Your quote{q.chosen ? ' (accepted)' : ''}</h2>
              <form action={T.saveVendorQuote}>
                <input type="hidden" name="event_id" value={event.id} /><input type="hidden" name="id" value={q.id} />
                <QuoteFields q={q} />
                {q.chosen ? <p className="muted small">The organiser has accepted this quote, so it can no longer be changed here.</p> : <button className="small">Save changes</button>}
              </form>
              {q.chosen ? null : <form action={T.deleteVendorQuote}><input type="hidden" name="event_id" value={event.id} /><input type="hidden" name="id" value={q.id} /><button className="small danger">Remove this quote</button></form>}
            </div>
          ))}
          <form action={T.saveVendorQuote} className="card">
            <h2>{mine.length ? 'Add another quote' : 'Send your cab quote'}</h2>
            <p className="muted small">One quote per cab type. The organiser sees it straight away.</p>
            <input type="hidden" name="event_id" value={event.id} />
            <QuoteFields />
            <button>Send quote</button>
          </form>
        </>
      ) : null}
      {!features.has('cab') && !features.has('travel') ? <p className="card muted">The organiser has not shared any lists for this event yet.</p> : null}
    </Dash>
  );
}
