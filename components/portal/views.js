// The content of each guest tab. Each one takes the loaded portal data `d` (see lib/portal.js).
import Link from 'next/link';
import Ico from './Ico.js';
import CopyBtn from './CopyBtn.js';
import ItineraryBoard from './ItineraryBoard.js';
import GuestFilter from './GuestFilter.js';
import { CabCard, CallButtons, ContactCard, FlightCard, HelpCard, HotelCard, PassCard, TimelineItem, iconOf, Hero } from './parts.js';
import LiveResults from '@/components/LiveResults.js';
import RequestBox from '@/components/RequestBox.js';
import { Badge } from '@/components/ui.js';
import { castVote, saveFoodPrefs, submitFeedback } from '@/app/actions/attendee.js';
import { deleteMyDocument, uploadDocument } from '@/app/actions/documents.js';
import { DOC_LABEL, DOC_SLOTS } from '@/lib/docstore.js';
import { whereText } from '@/lib/format.js';
import { calendarLink, mapsLink, parseAgenda } from '@/lib/publicpage.js';
import { TYPE_LABEL, timeOnly, toneOf } from '@/lib/portal.js';

const when = (d, tz) => new Date(d).toLocaleDateString('en-IN', { timeZone: tz, weekday: 'short', day: 'numeric', month: 'short' });
const upcoming = (b) => !b.starts_at || new Date(b.ends_at || b.starts_at).getTime() >= Date.now();
const firstUp = (list) => list.find(upcoming) || list[0] || null;

function SectionHead({ title, href, label }) {
  return (
    <div className="pt-sh"><h2>{title}</h2>{href ? <Link href={href}>{label} <Ico n="arrow" size={16} /></Link> : null}</div>
  );
}

// ---- Overview ----
function Tile({ href, tone, icon, label, value, sub, bar }) {
  return (
    <Link href={href} className="pt-tile">
      <span className={`pt-ti pt-${tone}`}><Ico n={icon} size={22} /></span>
      <div><small>{label}</small><b>{value}</b>{bar != null ? <div className="pt-mbar"><i style={{ width: `${bar}%` }} /></div> : sub ? <em>{sub}</em> : null}</div>
    </Link>
  );
}

function NextCard({ x, tz }) {
  const tone = toneOf(x.type);
  return (
    <article className={`pt-nextcard pt-${tone}`}>
      <span className="pt-tdot"><Ico n={iconOf(x.type)} size={22} sw={2} /></span>
      <div>
        <div className="pt-nc-k">{TYPE_LABEL[x.type] || 'Item'} · {x.starts_at ? `${when(x.starts_at, tz)}, ${timeOnly(x.starts_at, tz)}` : 'time to be confirmed'}</div>
        <h3>{x.title}</h3>
        {x.location ? <div className="pt-tc-s"><Ico n="pin" size={14} /> {x.location}</div> : null}
        {x.notes ? <p>{x.notes}</p> : null}
      </div>
    </article>
  );
}

export function Overview({ d }) {
  const { event, ev, user, features, confirmed, gated, tz, cabs, flights, hotels, timeline, next, docs, extras, contacts, escalation, helper, passGuest } = d;
  const slug = event.slug;
  const cab = firstUp(cabs);
  const flight = firstUp(flights);
  const hotel = firstUp(hotels);
  const hasDriver = cab && (cab.driver_name || cab.driver_phone);
  const tiles = [];
  if (!gated && passGuest) tiles.push(<Tile key="p" href={`/portal/${slug}/pass`} tone="g" icon="qr" label="Check-in pass" value="Ready" sub="Show the QR at the desk" />);
  if (!gated && features.has('cab')) tiles.push(<Tile key="c" href={`/portal/${slug}/trip`} tone="a" icon="car" label="Airport cab" value={hasDriver ? 'Driver assigned' : cab ? 'Booked' : 'Not booked yet'} sub={hasDriver ? [cab.driver_name, cab.vehicle_no].filter(Boolean).join(' · ') : 'Details appear here'} />);
  if (!gated && features.has('documents') && confirmed) tiles.push(<Tile key="d" href={`/portal/${slug}/documents`} tone="r" icon="file" label="ID documents" value={`${Math.min(docs.length, DOC_SLOTS.length)} of ${DOC_SLOTS.length} uploaded`} bar={Math.round((Math.min(docs.length, DOC_SLOTS.length) / DOC_SLOTS.length) * 100)} />);
  if (!gated && timeline.length) {
    const nDays = new Set(d.days.map((x) => x.key)).size;
    tiles.push(<Tile key="i" href={`/portal/${slug}/itinerary`} tone="i" icon="cal" label="Your itinerary" value={`${timeline.length} ${timeline.length === 1 ? 'item' : 'items'}`} sub={`${nDays} ${nDays === 1 ? 'day' : 'days'}${flights.length ? ` · ${flights.length} flight${flights.length > 1 ? 's' : ''}` : ''}${cabs.length ? ` · ${cabs.length} cab${cabs.length > 1 ? 's' : ''}` : ''}`} />);
  }
  if (!gated && confirmed && features.has('meals') && d.myGuestIds.length) {
    const dl = d.food.diet === 'veg' ? 'Veg' : d.food.diet === 'nonveg' ? 'Non-veg' : '';
    tiles.push(<Tile key="m" href={`/portal/${slug}/meals#food`} tone="r" icon="fork" label="Food preference" value={dl || 'Tell us'} sub={dl ? (d.food.notes ? 'Allergy note saved' : 'Tap to add any allergies') : 'Veg or Non-veg, and any allergies'} />);
  }
  const coming = timeline.filter((x) => x !== next && (!x.starts_at || new Date(x.starts_at).getTime() >= (next?.starts_at ? new Date(next.starts_at).getTime() : 0))).slice(0, 4);

  return (
    <>
      <Hero d={d} name={user.full_name} />
      {event.registration_status === 'waitlisted' ? <p className="pt-banner pt-warn">You are on the waitlist. We will email you if a place opens up.</p> : null}
      {event.registration_status === 'pending' ? <p className="pt-banner pt-info">Your registration is waiting for approval. We will email you as soon as it is accepted, and your itinerary will appear here.</p> : null}
      {event.registration_status === 'rejected' ? <p className="pt-banner pt-bad">Your registration was not accepted this time. If you think this is a mistake, please contact us.</p> : null}
      {tiles.length ? <div className={`pt-tiles pt-n${tiles.length}`}>{tiles}</div> : null}
      <div className="pt-cols">
        <div className="pt-c1">
          {confirmed && next ? (
            <>
              <SectionHead title="Next up" href={`/portal/${slug}/${next.type === 'flight' || next.type === 'cab' || next.type === 'hotel' ? 'trip' : 'itinerary'}`} label={next.type === 'flight' || next.type === 'cab' || next.type === 'hotel' ? 'See my trip' : 'Full itinerary'} />
              {next.booking && next.type === 'flight' ? <FlightCard b={next.booking} tz={tz} /> : <NextCard x={next} tz={tz} />}
            </>
          ) : null}
          {cab ? (
            <>
              <SectionHead title="Your airport cab" href={`/portal/${slug}/trip`} label="Open My trip" />
              <CabCard b={cab} tz={tz} />
            </>
          ) : null}
          {coming.length ? (
            <>
              <SectionHead title="Coming up" href={`/portal/${slug}/itinerary`} label="Full itinerary" />
              <div className="pt-tl">{coming.map((x) => <TimelineItem key={x.key} x={x} tz={tz} />)}</div>
            </>
          ) : null}
          {String(event.description ?? '').trim() ? (
            <>
              <SectionHead title="About this event" />
              <div className="pt-about"><p>{event.description}</p>{ev.venue ? <a className="pt-btn pt-sec" href={mapsLink(ev.venue)} target="_blank" rel="noreferrer"><Ico n="nav" size={17} /> Directions to the venue</a> : null}</div>
            </>
          ) : null}
          {extras.length ? (
            <>
              <SectionHead title="More for you" />
              <div className="pt-extras">{extras.map((x) => <div key={x.id} className="pt-extra"><b>{x.title}</b><p>{x.details}</p></div>)}</div>
            </>
          ) : null}
          {gated && (contacts.length || escalation.length) ? (
            <>
              <SectionHead title="Contacts and support" />
              <div className="pt-cgrid">{[...contacts, ...escalation].map((c) => <ContactCard key={c.id} c={c} tag={c.is_escalation ? 'ESCALATION' : 'YOUR CONTACT'} tone={c.is_escalation ? 'tea' : 'ind'} />)}</div>
            </>
          ) : null}
        </div>
        <div className="pt-c2">
          {passGuest ? <PassCard passGuest={passGuest} user={user} ev={ev} /> : null}
          {!gated ? <HelpCard c={helper} /> : null}
          {hotel ? <HotelCard b={hotel} tz={tz} venue={ev.venue} /> : null}
        </div>
      </div>
    </>
  );
}

// ---- My pass ----
export function PassTab({ d }) {
  const { user, ev, passGuest, tz } = d;
  const w = ev.starts_at ? `${when(ev.starts_at, tz)}${ev.venue ? ` · ${ev.venue}` : ''}` : whereText(ev);
  return (
    <div className="pt-narrow">
      <PassCard passGuest={passGuest} user={user} ev={ev} big />
      <div className="pt-passinfo">
        <div><Ico n="cal" size={18} /><span>{w}</span></div>
        <div><Ico n="shield" size={18} /><span>Your pass is for you only. It is checked once at the desk.</span></div>
        <div><Ico n="phone" size={18} /><span>No signal at the venue? Open this page once now and keep it on your phone, or use full screen.</span></div>
      </div>
    </div>
  );
}

// ---- My trip ----
export function TripTab({ d, show }) {
  const { tz, ev, cabs, flights, hotels, helper, bookings } = d;
  const steps = [];
  const want = (k) => !show || show === 'all' || show === k;
  if (want('flight')) for (const b of flights) steps.push({ at: b.starts_at, label: 'Getting there', node: <FlightCard b={b} tz={tz} />, key: b.id });
  if (want('cab')) for (const b of cabs) steps.push({ at: b.starts_at, label: b.from_place?.toLowerCase().includes('airport') ? 'Airport pickup' : 'Your cab', node: <CabCard b={b} tz={tz} big />, key: b.id });
  if (want('hotel')) for (const b of hotels) steps.push({ at: b.starts_at, label: 'Your stay', node: <HotelCard b={b} tz={tz} wide venue={ev.venue} />, key: b.id });
  steps.sort((a, b) => (a.at ? new Date(a.at).getTime() : Infinity) - (b.at ? new Date(b.at).getTime() : Infinity));
  const glance = [];
  const f = firstUp(flights), c = firstUp(cabs), h = firstUp(hotels);
  if (f?.ends_at) glance.push({ tone: 'i', icon: 'plane', k: 'Arrive', v: `${when(f.ends_at, tz)}, ${timeOnly(f.ends_at, tz)}` });
  if (c?.starts_at) glance.push({ tone: 'a', icon: 'car', k: 'Cab waiting', v: `${timeOnly(c.starts_at, tz)}${c.from_place ? ` at ${c.from_place}` : ''}` });
  if (h?.starts_at) glance.push({ tone: 't', icon: 'bed', k: 'Hotel check-in', v: `${when(h.starts_at, tz)}, from ${timeOnly(h.starts_at, tz)}` });
  if (h?.ends_at) glance.push({ tone: 'g', icon: 'check', k: 'Check-out', v: `${when(h.ends_at, tz)}, by ${timeOnly(h.ends_at, tz)}` });
  const slug = d.event.slug;
  // Only the parts of the trip this event has switched on (cab, flight, hotel) are mentioned.
  const parts = [d.features.has('cab') && 'cab', d.features.has('flight') && 'tickets', d.features.has('hotel') && 'hotel'].filter(Boolean);
  const tripWords = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]} details` : `${parts[0] || 'trip'} details`;
  const seg = [['all', 'All'], ...(flights.length ? [['flight', 'Flight']] : []), ...(cabs.length ? [['cab', 'Cab']] : []), ...(hotels.length ? [['hotel', 'Hotel']] : [])];
  return (
    <>
      {seg.length > 2 ? (
        <div className="pt-seg" role="group" aria-label="Show">
          {seg.map(([k, l]) => <Link key={k} href={k === 'all' ? `/portal/${slug}/trip` : `/portal/${slug}/trip?show=${k}`} className={(show || 'all') === k ? 'on' : ''}>{l}</Link>)}
        </div>
      ) : null}
      {bookings.length === 0 ? (
        <div className="pt-emptycard"><Ico n="car" size={28} /><b>Your trip is not booked yet</b><p>Your team will add your {tripWords} here once {tripWords.includes(' and ') ? 'they are' : 'it is'} booked.</p></div>
      ) : (
        <div className="pt-cols">
          <div className="pt-c1">
            {steps.map((s, i) => (
              <div key={s.key} className="pt-step">
                <span className="pt-sn">{i + 1}</span>
                <div className="pt-sc"><div className="pt-sdate">{s.at ? `${when(s.at, tz)} · ` : ''}{s.label}</div>{s.node}</div>
              </div>
            ))}
          </div>
          <div className="pt-c2">
            {glance.length ? (
              <div className="pt-glance"><h4>Trip at a glance</h4>{glance.map((g) => <div key={g.k} className="pt-gl"><span className={`pt-ti pt-sm pt-${g.tone}`}><Ico n={g.icon} size={18} sw={g.icon === 'check' ? 2.4 : 1.8} /></span><div><small>{g.k}</small><b>{g.v}</b></div></div>)}</div>
            ) : null}
            <HelpCard c={helper} />
            {cabs.some((x) => x.driver_phone) ? <div className="pt-tip"><Ico n="bell" size={18} /><div><b>Running late or flight delayed?</b><span>Call your driver directly. They will wait and adjust the pickup.</span></div></div> : null}
          </div>
        </div>
      )}
    </>
  );
}

// ---- Itinerary ----
const FILTERS = [['session', 'Sessions', 'ind'], ['flight', 'Flights', 'sky'], ['cab', 'Cabs', 'amb'], ['hotel', 'Hotel', 'tea'], ['meal', 'Meals', 'ros']];
const filterOf = (type) => (type === 'pickup' || type === 'transfer' ? 'cab' : type === 'other' ? 'session' : type);

export function ItineraryTab({ d }) {
  const { tz, days, next, cabs, helper } = d;
  const rows = [];
  for (const day of days) for (const x of day.rows) rows.push({ id: x.key, day: day.key, type: filterOf(x.type), node: <TimelineItem x={x} tz={tz} isNext={next === x} /> });
  const present = new Set(rows.map((r) => r.type));
  const types = FILTERS.filter(([k]) => present.has(k)).map(([key, label, tone]) => ({ key, label, tone }));
  const cab = firstUp(cabs);
  return (
    <div className="pt-cols">
      <div className="pt-c1">
        <ItineraryBoard days={days.map((x) => ({ key: x.key, label: x.label, short: x.short, count: x.rows.length }))} rows={rows} types={types} />
      </div>
      <div className="pt-c2">
        {cab ? <CabCard b={cab} tz={tz} /> : null}
        <HelpCard c={helper} />
      </div>
    </div>
  );
}

// ---- Agenda ----
export function AgendaTab({ d }) {
  const rows = parseAgenda(d.ev.agenda);
  return (
    <div className="pt-narrow pt-wide">
      <div className="pt-tl pt-tl-big">
        {rows.map((r, i) => r.heading ? (
          <div key={i} className="pt-dayh"><b>{r.heading}</b></div>
        ) : (
          <div key={i} className="pt-tli pt-ind">
            <div className="pt-tt">{r.time}</div>
            <span className="pt-tdot"><Ico n="cal" size={16} sw={2} /></span>
            <div className="pt-tc"><div className="pt-tc-h"><b>{r.title}</b></div>{r.who ? <div className="pt-tc-s"><Ico n="users" size={14} /> {r.who}</div> : null}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ---- Meals ----
export function MealsTab({ d }) {
  const { meals, tz, event, food, myGuestIds } = d;
  const daysNo = [...new Set(meals.map((m) => m.day_no))];
  return (
    <div className="pt-narrow pt-wide">
      {myGuestIds.length ? (
        <form action={saveFoodPrefs} className="pt-food" id="food">
          <input type="hidden" name="event_id" value={event.event_id} />
          <div className="pt-food-h"><span className="pt-ti pt-r"><Ico n="fork" size={20} sw={2} /></span><div><h2>Your food preference</h2><p>Tell us what you eat so the kitchen can plan for you. You can change this any time.</p></div></div>
          <div className="pt-diet-pick" role="radiogroup" aria-label="Food preference">
            <label className="pt-pick pt-pick-veg"><input type="radio" name="diet" value="veg" defaultChecked={food.diet === 'veg'} /><span><i className="pt-dot pt-dot-veg" aria-hidden="true" /><b>Veg</b><small>Vegetarian food only</small></span></label>
            <label className="pt-pick pt-pick-nonveg"><input type="radio" name="diet" value="nonveg" defaultChecked={food.diet === 'nonveg'} /><span><i className="pt-dot pt-dot-nonveg" aria-hidden="true" /><b>Non-veg</b><small>I eat non-vegetarian food too</small></span></label>
          </div>
          <label htmlFor="food_notes">Any allergies or food notes? <span className="pt-opt">(optional)</span></label>
          <textarea id="food_notes" name="food_notes" rows={3} maxLength={1000} defaultValue={food.notes} placeholder="For example: allergic to peanuts, no onion or garlic, gluten free" />
          <div className="pt-food-f"><button>Save my preference</button>{food.diet || food.notes ? <span className="pt-saved"><Ico n="check" size={14} sw={2.4} /> Saved{food.diet ? `: ${food.diet === 'veg' ? 'Veg' : 'Non-veg'}` : ''}{food.notes ? ', with a note' : ''}</span> : <span className="pt-saved pt-saved-no">Not told us yet</span>}</div>
        </form>
      ) : null}
      {meals.length === 0 ? <p className="pt-empty">Your hosts have not added the meals yet. They will appear here.</p> : null}
      {daysNo.map((n) => (
        <section key={n} className="pt-dayblock">
          <div className="pt-dayh"><b>Day {n}</b></div>
          <div className="pt-tl pt-tl-big">
            {meals.filter((m) => m.day_no === n).map((m) => (
              <div key={m.id} className="pt-tli pt-ros">
                <div className="pt-tt" />
                <span className="pt-tdot"><Ico n="fork" size={16} sw={2} /></span>
                <div className="pt-tc">
                  <div className="pt-tc-h"><b>{m.meal}</b></div>
                  {m.place ? <div className="pt-tc-s"><Ico n="pin" size={14} /> {m.place}</div> : null}
                  {m.menu ? <div className="pt-tc-n">{m.menu}</div> : null}
                  {m.dietary ? <div className="pt-tc-n pt-diet">{m.dietary}</div> : null}
                </div>
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

// ---- Documents ----
export function DocumentsTab({ d }) {
  const { event, docs, retention } = d;
  const done = DOC_SLOTS.filter((sl) => docs.some((x) => x.doc_type === sl.key)).length;
  return (
    <div className="pt-narrow pt-wide">
      <div className="pt-docintro">
        <div><b>{done} of {DOC_SLOTS.length} uploaded</b><div className="pt-mbar"><i style={{ width: `${Math.round((done / DOC_SLOTS.length) * 100)}%` }} /></div></div>
        <p>So the hotel can check you in before you arrive, upload two documents: Document 1 to confirm who you are and Document 2 to confirm your address. Use a scan or photo (PDF, JPG or PNG, up to 4 MB each). A clear JPG or PNG lets the registration desk match your face on the day without seeing the rest of the document; a PDF is only shared with the hotel. If you would rather not, call the support number and we will help.</p>
      </div>
      <div className="pt-docgrid">
        {DOC_SLOTS.map((sl) => {
          const x = docs.find((y) => y.doc_type === sl.key);
          const tone = x ? (x.status === 'verified' ? 'ok' : x.status === 'rejected' ? 'bad' : 'warn') : 'off';
          return (
            <div key={sl.key} className={`pt-doc pt-doc-${tone}`}>
              <div className="pt-doc-h"><span className="pt-ti pt-r"><Ico n="file" size={20} /></span><div><b>Document {sl.n}</b><small>{sl.title}</small></div>
                {x ? <Badge tone={x.status === 'verified' ? 'green' : x.status === 'rejected' ? 'red' : 'amber'}>{x.status === 'uploaded' ? 'received' : x.status}</Badge> : <span className="pt-pill pt-off">Not uploaded</span>}
              </div>
              {x ? (
                <div className="act-row" style={{ alignItems: 'center', marginTop: 6 }}>
                  <div style={{ flex: 1 }}><b>{x.kind || sl.title}</b>
                    <div className="muted small">{x.file_name}{x.note ? ` · ${x.note}` : ''}</div></div>
                  {x.status !== 'verified' ? <form action={deleteMyDocument}><input type="hidden" name="id" value={x.id} /><button className="small danger" style={{ marginTop: 0 }}>Delete</button></form> : null}
                </div>
              ) : <p className="muted small" style={{ margin: '6px 0' }}>Not uploaded yet.</p>}
              {x && x.status === 'verified' ? null : (
                <form action={uploadDocument} encType="multipart/form-data" style={{ marginTop: 8 }}>
                  <input type="hidden" name="event_id" value={event.event_id} />
                  <input type="hidden" name="doc_type" value={sl.key} />
                  <label htmlFor={`kind-${sl.key}`}>Which document</label>
                  <select id={`kind-${sl.key}`} name="kind" defaultValue={x?.kind || sl.kinds[0]}>{sl.kinds.map((k) => <option key={k}>{k}</option>)}</select>
                  <label htmlFor={`file-${sl.key}`}>File</label>
                  <input id={`file-${sl.key}`} name="file" type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" required />
                  <label className="tog" style={{ marginTop: 10 }}><input type="checkbox" name="consent" /><i /> I agree that Eventora may keep this document, share it with the hotel for my check-in, and show only the photo of my face from it (nothing else of the document) to the registration desk on the event day so they can match my face with my photo. It is deleted {retention} days after the event.</label>
                  <button>{x ? 'Replace' : 'Upload'}</button>
                </form>
              )}
            </div>
          );
        })}
      </div>
      {docs.filter((x) => !DOC_SLOTS.some((sl) => sl.key === x.doc_type)).map((x) => (
        <div key={x.id} className="act-row" style={{ alignItems: 'center' }}>
          <div style={{ flex: 1 }}><b>{DOC_LABEL[x.doc_type]}</b> <Badge tone={x.status === 'verified' ? 'green' : x.status === 'rejected' ? 'red' : 'amber'}>{x.status === 'uploaded' ? 'received' : x.status}</Badge>
            <div className="muted small">{x.file_name}</div></div>
        </div>
      ))}
    </div>
  );
}

// ---- Contacts ----
export function ContactsTab({ d }) {
  const { cabs, contacts, escalation, hotels, tz, ev } = d;
  const drivers = cabs.filter((c) => c.driver_name || c.driver_phone);
  const hotel = firstUp(hotels);
  return (
    <>
      <div className="pt-cgrid">
        {drivers.map((b) => (
          <div key={b.id} className="pt-cc pt-cc-drv">
            <div className="pt-cc-t"><span className="pt-tpill pt-amb"><Ico n="car" size={14} /> YOUR DRIVER</span><span className="pt-pill pt-ok"><i className="pt-dot" /> Assigned</span></div>
            <div className="pt-cc-p"><span className="pt-dav pt-dav-m">{b.driver_name ? b.driver_name.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase() : 'D'}</span><div><h3>{b.driver_name || 'Driver'}</h3><small>{b.details || ''}{b.vehicle_no ? <> {b.details ? '· ' : ''}<span className="pt-plate pt-plate-s">{b.vehicle_no}</span></> : null}</small></div></div>
            {b.driver_phone ? <div className="pt-cc-i pt-plain"><Ico n="phone" size={16} /> {b.driver_phone}</div> : null}
            {b.starts_at ? <div className="pt-cc-i pt-plain"><Ico n="clock" size={16} /> Pickup {when(b.starts_at, tz)}, {timeOnly(b.starts_at, tz)}{b.from_place ? ` · ${b.from_place}` : ''}</div> : null}
            <CallButtons phone={b.driver_phone} name={b.driver_name || 'driver'} copy />
          </div>
        ))}
        {contacts.map((c) => <ContactCard key={c.id} c={c} tag="YOUR CONTACT" tone="ind" />)}
        {hotel ? (
          <div className="pt-cc">
            <div className="pt-cc-t"><span className="pt-tpill pt-tea"><Ico n="bed" size={14} /> YOUR HOTEL</span></div>
            <div className="pt-cc-p"><span className="pt-hav pt-hav-l pt-hav-g">{(hotel.provider || 'H').slice(0, 2).toUpperCase()}</span><div><h3>{hotel.provider || 'Your hotel'}</h3>{hotel.reference ? <small>Confirmation {hotel.reference}</small> : null}</div></div>
            {hotel.starts_at ? <div className="pt-cc-i pt-plain"><Ico n="clock" size={16} /> Check-in {when(hotel.starts_at, tz)}, from {timeOnly(hotel.starts_at, tz)}</div> : null}
            <div className="pt-callrow">
              <a className="pt-btn pt-sec" href={mapsLink([hotel.provider, hotel.to_place || hotel.from_place || ev.venue].filter(Boolean).join(' '))} target="_blank" rel="noreferrer"><Ico n="nav" size={18} /> Directions</a>
              {hotel.reference ? <CopyBtn value={hotel.reference} label="Copy confirmation" className="pt-btn pt-sec" /> : null}
            </div>
          </div>
        ) : null}
      </div>
      {escalation.length > 0 ? (
        <div className="pt-esc">
          <div className="pt-esc-h"><Ico n="shield" size={22} /><div><b>If your contact cannot help</b><span>If your contact cannot help, message us on WhatsApp or by email and we will respond as soon as we can.</span></div></div>
          <div className="pt-cgrid">{escalation.map((c) => <ContactCard key={c.id} c={c} tag="HELP DESK" tone="tea" />)}</div>
        </div>
      ) : null}
    </>
  );
}

// ---- Requests ----
export function RequestsTab({ d }) {
  return (
    <div className="pt-narrow pt-wide">
      <RequestBox eventId={d.event.event_id} source="guest" list={d.requests} tz={d.tz} intro="Need a cab, a hotel room, a flight change or anything else? Tell us what you need and the team will reply here." />
    </div>
  );
}

// ---- Guest list ----
export function GuestsTab({ d }) {
  return (
    <div className="pt-narrow pt-wide">
      {d.guests.length === 0 ? <p className="pt-empty">No guests listed yet.</p> : <GuestFilter people={d.guests.map((g) => ({ name: g.name, company: g.company || '' }))} />}
    </div>
  );
}

// ---- Polls and feedback ----
export function PollsTab({ d }) {
  const { polls, form, questions, submitted, ev, event } = d;
  return (
    <div className="pt-narrow pt-wide">
      {polls.map((p) => (
        <div key={p.id} id={`poll-${p.id}`} className="pt-poll">
          <div className="pt-poll-h"><span className={`pt-pill pt-${p.status === 'open' ? 'ok' : 'off'}`}>{p.status === 'open' ? 'Live poll' : 'Closed'}</span></div>
          <h2>{p.question}</h2>
          {p.status === 'open' && !p.myVote ? (
            <form action={castVote}>
              <input type="hidden" name="poll_id" value={p.id} />
              {p.options.map((o) => (
                <label key={o.id} className="opt"><input type="radio" name="option_id" value={o.id} required /> {o.label}</label>
              ))}
              <button>Vote</button>
            </form>
          ) : (
            <>
              {p.myVote ? <p className="muted small">Thanks, your vote is in.</p> : null}
              <LiveResults pollId={p.id} initial={{ status: p.status, options: p.options }} />
            </>
          )}
        </div>
      ))}
      {form ? (
        <div id="feedback" className="pt-poll">
          <div className="pt-poll-h"><span className="pt-pill pt-ok">Feedback</span></div>
          <h2>{form.title}</h2>
          {submitted ? <p className="muted">Thank you, we have your feedback.</p> : (
            <form action={submitFeedback}>
              <input type="hidden" name="form_id" value={form.id} />
              {questions.map((q) => (
                <div key={q.id}>
                  <label htmlFor={`q_${q.id}`}>{q.prompt}</label>
                  {q.kind === 'rating' ? (
                    <select id={`q_${q.id}`} name={`q_${q.id}`} required defaultValue="">
                      <option value="" disabled>Choose 1 to 5</option>
                      {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}
                    </select>
                  ) : <textarea id={`q_${q.id}`} name={`q_${q.id}`} />}
                </div>
              ))}
              <button>Send feedback</button>
            </form>
          )}
        </div>
      ) : null}
      {d.features.has('feedback') && ev.google_review_url && (submitted || event.registration_status === 'attended') ? (
        <div className="pt-poll"><h2>Enjoyed it?</h2><p className="muted">A Google review helps other people find us. It takes a minute.</p>
          <a className="btn" href={ev.google_review_url} target="_blank" rel="noreferrer">Leave a Google review</a></div>
      ) : null}
    </div>
  );
}

export const TAB_TITLES = {
  pass: ['My pass', 'Your QR code for the registration desk.'],
  trip: ['My trip', 'Everything for getting there and where you are staying, in one place.'],
  itinerary: ['My itinerary', 'Your personal schedule: sessions, travel and meals. Tap a day to focus on it.'],
  agenda: ['Agenda', 'What is happening, in order.'],
  meals: ['Meals', 'Breakfast, lunch, dinner and more, with the menu and place.'],
  documents: ['ID documents', 'Upload once so the hotel can check you in before you arrive.'],
  contacts: ['Contacts', 'The people to call, all in one place. One tap to call or message.'],
  requests: ['Requests', 'Ask the team for a cab, a hotel or anything else. The answer shows here and in your notifications.'],
  guests: ['Guest list', 'Who else is attending.'],
  polls: ['Polls and feedback', 'Have your say during and after the event.'],
};
export const itineraryAction = (d) => {
  const cal = calendarLink(d.ev, whereText(d.ev));
  return cal ? <a className="pt-b-ind" href={cal} target="_blank" rel="noreferrer"><Ico n="cal" size={18} /> Add the event to my calendar</a> : null;
};
