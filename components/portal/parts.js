// The pieces the guest pages are built from. All server components (the few buttons that need the browser are in their own files).
import Link from 'next/link';
import Ico from './Ico.js';
import CopyBtn from './CopyBtn.js';
import FullPass from './FullPass.js';
import Ticker from './Ticker.js';
import { qrSvg } from '@/lib/qr.js';
import { passCode } from '@/lib/qrpass.js';
import { joinLink, whereText } from '@/lib/format.js';
import { calendarLink, countdown, coverOf, dateText, formatBadge, kindLabel, mapsLink, paletteFor } from '@/lib/publicpage.js';
import { TYPE_LABEL, durationText, initials, seatFrom, telHref, timeOnly, toneOf, waHref } from '@/lib/portal.js';

const ICON_OF = { session: 'cal', flight: 'plane', cab: 'car', pickup: 'car', transfer: 'car', hotel: 'bed', meal: 'fork', other: 'cal' };
export const iconOf = (type) => ICON_OF[type] || 'cal';

const statusTone = (s) => (s === 'booked' ? 'ok' : s === 'cancelled' ? 'bad' : 'warn');
const statusText = (s) => ({ booked: 'Booked', not_booked: 'Not booked yet', cancelled: 'Cancelled', delayed: 'delayed', changed: 'changed' })[s] || s;

// Call and WhatsApp buttons. Each one only appears when there is a number to use.
export function CallButtons({ phone, whatsapp, name, big = false, copy = false }) {
  const tel = telHref(phone);
  const wa = waHref(whatsapp || phone);
  if (!tel && !wa) return null;
  return (
    <div className={`pt-callrow${big ? ' pt-big' : ''}`}>
      {tel ? (
        <a className="pt-btn pt-call" href={tel} aria-label={`Call ${name}`}>
          <Ico n="phone" size={big ? 22 : 18} />
          <span className="pt-bl">Call{name ? ` ${String(name).split(' ')[0]}` : ''}{big ? <small>{phone}</small> : null}</span>
        </a>
      ) : null}
      {wa ? <a className="pt-btn pt-wa" href={wa} target="_blank" rel="noreferrer" aria-label={`WhatsApp ${name}`}><Ico n="chat" size={big ? 20 : 18} /> WhatsApp</a> : null}
      {copy && phone ? <CopyBtn value={phone} label="Copy number" className="pt-btn pt-sec" /> : null}
    </div>
  );
}

// The airport cab and its driver: the card a guest opens when they are looking for the driver.
export function CabCard({ b, tz, big = false }) {
  const hasDriver = b.driver_name || b.driver_phone || b.vehicle_no;
  const when = b.starts_at ? `${new Date(b.starts_at).toLocaleDateString('en-IN', { timeZone: tz, weekday: 'short', day: 'numeric', month: 'short' })}, ${timeOnly(b.starts_at, tz)}` : '';
  return (
    <article className={`pt-cab bk-cab${big ? ' pt-cab-big' : ''}`}>
      <div className="pt-cab-top">
        <span className="pt-tpill pt-amb"><Ico n="car" size={14} /> {b.provider ? b.provider.toUpperCase() : 'CAB'}</span>
        <span className={`pt-pill pt-${hasDriver ? 'ok' : 'warn'}`}>{hasDriver ? <><i className="pt-dot" /> Driver assigned</> : 'Driver to be assigned'}</span>
        {b.status && b.status !== 'booked' ? <span className={`pt-pill pt-${statusTone(b.status)}`}>{statusText(b.status)}</span> : null}
      </div>
      <div className="pt-cab-body">
        {hasDriver ? (
          <div className="pt-drv">
            <span className="pt-dav">{initials(b.driver_name || 'Driver')}</span>
            <div>
              <small>Your driver</small>
              <h3>{b.driver_name || 'Driver details soon'}</h3>
              {b.vehicle_no ? <span className="pt-plate">{b.vehicle_no}</span> : null}
              {b.details ? <div className="pt-veh">{b.details}</div> : null}
            </div>
          </div>
        ) : (
          <div className="pt-drv"><span className="pt-dav pt-dav-off"><Ico n="car" size={28} /></span><div><small>Your cab</small><h3>{b.provider || 'Cab booked'}</h3><div className="pt-veh">Your team will add the driver&apos;s name and number here before pickup.</div></div></div>
        )}
        {(b.from_place || b.to_place || when) ? (
          <div className="pt-trip">
            <div className="pt-st"><span className="pt-sd pt-a" /><div><small>Pickup{when ? ` · ${when}` : ''}</small><b>{b.from_place || 'To be confirmed'}</b></div></div>
            <div className="pt-sl" />
            <div className="pt-st"><span className="pt-sd pt-g" /><div><small>Drop</small><b>{b.to_place || 'To be confirmed'}</b></div></div>
          </div>
        ) : null}
      </div>
      {b.remarks ? <div className="pt-note"><Ico n="shield" size={18} /> {b.remarks}</div> : null}
      {b.driver_phone ? <CallButtons phone={b.driver_phone} name={b.driver_name || 'driver'} big copy /> : null}
      {b.reference ? <div className="pt-ref">Booking reference <b>{b.reference}</b></div> : null}
    </article>
  );
}

// A flight as a ticket.
export function FlightCard({ b, tz }) {
  const seat = seatFrom(b.details);
  const dur = durationText(b.starts_at, b.ends_at);
  const [from, to] = [b.from_place, b.to_place];
  return (
    <article className="pt-ticket bk-flight">
      <div className="pt-tk-l">
        <span className="pt-tpill pt-sky"><Ico n="plane" size={14} /> FLIGHT</span>
        {b.starts_at ? <><div className="pt-tk-d">{new Date(b.starts_at).toLocaleDateString('en-IN', { timeZone: tz, weekday: 'short', day: 'numeric', month: 'short' })}</div><div className="pt-tk-t">{timeOnly(b.starts_at, tz)}</div></> : <div className="pt-tk-t">Time to be confirmed</div>}
      </div>
      <div className="pt-tk-r">
        <div className="pt-tk-h"><b>{b.provider || 'Flight'}{b.reference ? ` ${b.reference}` : ''}</b><span className={`pt-pill pt-${statusTone(b.status)}`}>{statusText(b.status)}</span></div>
        {(from || to) ? (
          <div className="pt-route">
            <div><strong>{from || '…'}</strong><span>{b.starts_at ? timeOnly(b.starts_at, tz) : ''}</span></div>
            <div className="pt-rline"><i /><Ico n="plane" size={22} style={{ transform: 'rotate(45deg)' }} /><i /></div>
            <div className="pt-rr"><strong>{to || '…'}</strong><span>{b.ends_at ? timeOnly(b.ends_at, tz) : ''}</span></div>
          </div>
        ) : b.details ? <p className="pt-flightnote">{b.details}</p> : null}
        <div className="pt-facts">
          {seat ? <div><small>Seat</small><b>{seat}</b></div> : null}
          {dur ? <div><small>Duration</small><b>{dur}</b></div> : null}
          {b.reference ? <div><small>PNR</small><b>{b.reference} <CopyBtn value={b.reference} label="" className="pt-copy pt-copy-i" /></b></div> : null}
        </div>
        {(from || to) && b.details && !seat ? <p className="pt-flightnote">{b.details}</p> : null}
      </div>
    </article>
  );
}

// A hotel stay.
export function HotelCard({ b, tz, wide = false, venue = '' }) {
  const nights = b.starts_at && b.ends_at ? Math.max(1, Math.round((new Date(b.ends_at).getTime() - new Date(b.starts_at).getTime()) / 86400000)) : 0;
  const where = [b.provider, b.to_place || b.from_place || venue].filter(Boolean).join(' ');
  const day = (d) => new Date(d).toLocaleDateString('en-IN', { timeZone: tz, weekday: 'short', day: 'numeric', month: 'short' });
  return (
    <article className={`pt-hotel bk-hotel${wide ? ' pt-wide' : ''}`}>
      <div className="pt-h-img">
        <span className="pt-tpill pt-tea-w"><Ico n="bed" size={14} /> HOTEL</span>
        <div className="pt-h-n">{b.provider || 'Your hotel'}</div>
        {b.details ? <div className="pt-h-s">{b.details}</div> : null}
      </div>
      <div className="pt-h-b">
        <div className="pt-h-g">
          <div><small>Check-in</small><b>{b.starts_at ? day(b.starts_at) : 'To be confirmed'}</b>{b.starts_at ? <em>from {timeOnly(b.starts_at, tz)}</em> : null}</div>
          {nights ? <span className="pt-h-nt">{nights} {nights === 1 ? 'night' : 'nights'}</span> : null}
          <div className="pt-r"><small>Check-out</small><b>{b.ends_at ? day(b.ends_at) : 'To be confirmed'}</b>{b.ends_at ? <em>by {timeOnly(b.ends_at, tz)}</em> : null}</div>
        </div>
        {b.reference ? <div className="pt-h-r"><span><small>Confirmation</small><b>{b.reference}</b></span><CopyBtn value={b.reference} label="Copy" /></div> : null}
        <div className="pt-h-btn">
          {where ? <a className="pt-btn pt-sec" href={mapsLink(where)} target="_blank" rel="noreferrer"><Ico n="nav" size={17} /> Directions</a> : null}
          {b.status && b.status !== 'booked' ? <span className={`pt-pill pt-${statusTone(b.status)}`}>{statusText(b.status)}</span> : null}
        </div>
      </div>
    </article>
  );
}

// "Need a hand?": the guest's own contact with Call and WhatsApp.
export function HelpCard({ c }) {
  if (!c) return null;
  return (
    <div className="pt-help">
      <h4>Need a hand?</h4>
      <div className="pt-hp"><span className="pt-hav">{initials(c.name)}</span><div><b>{c.name}</b><small>{[c.category, c.role_title].filter(Boolean).join(' · ') || 'Your contact'}</small></div></div>
      <CallButtons phone={c.phone} whatsapp={c.whatsapp} name={c.name} />
      <p>If your contact is busy, message the help desk and we will respond as soon as we can.</p>
    </div>
  );
}

// The check-in pass: the QR, the name and a full-screen button.
export function PassCard({ passGuest, user, ev, big = false }) {
  if (!passGuest) return null;
  const svg = qrSvg(passCode(passGuest.id), { size: big ? 260 : 190 });
  return (
    <div className={`pt-pass${big ? ' pt-pass-big' : ''}`} id="pass">
      <div className="pt-ps-h"><span className="pt-tpill pt-ind"><Ico n="qr" size={14} /> Your check-in pass</span><span className="pt-pill pt-ok">Valid</span></div>
      <div className="pt-qr" dangerouslySetInnerHTML={{ __html: svg }} />
      <b>{user.full_name || user.email}</b>
      <small>{ev.title}</small>
      <p className="pt-passnote">Show this QR code at the registration desk on the day. It is only for you, so please do not share it.</p>
      <FullPass name={user.full_name || user.email} event={ev.title}><div dangerouslySetInnerHTML={{ __html: qrSvg(passCode(passGuest.id), { size: 320 }) }} /></FullPass>
    </div>
  );
}

// The big banner at the top of the Overview.
export function Hero({ d, name }) {
  const { event, ev, confirmed, next, tz } = d;
  const pal = paletteFor(event.slug);
  const cover = coverOf(ev);
  const when = dateText(ev);
  const cd = countdown(ev);
  const online = confirmed ? joinLink(ev) : '';
  const cal = calendarLink(ev, whereText(ev));
  const first = String(name || '').trim().split(/\s+/)[0];
  const style = { '--c1': pal.a, '--c2': pal.b, '--c3': pal.c };
  const status = { confirmed: 'You are confirmed', attended: 'You attended', waitlisted: 'On the waitlist', pending: 'Waiting for approval', rejected: 'Not accepted' }[event.registration_status] || event.registration_status;
  return (
    <section className={`pt-hero${cover ? ' pt-hero-cover' : ''}`} style={style}>
      {cover ? <div className="pt-hero-img" style={{ backgroundImage: `url("${cover}")` }} /> : null}
      <div className="pt-hero-art" />
      <div className="pt-hero-l">
        <div className="pt-tags">
          <span className="pt-chip pt-w">{kindLabel(ev)}</span>
          <span className="pt-chip pt-g">{formatBadge(ev)}</span>
          <span className={`pt-chip ${confirmed ? 'pt-ok' : 'pt-wait'}`}>{confirmed ? <Ico n="check" size={14} sw={2.6} /> : null} {status}</span>
        </div>
        <h1>{first ? `Welcome, ${first}.` : 'Welcome.'}<span>{event.title}</span></h1>
        <div className="pt-hmeta">
          <span><Ico n="cal" size={18} /> {when.big}{when.small ? ` · ${when.small}` : ''}</span>
          <span><Ico n="pin" size={18} /> {whereText(ev)}</span>
        </div>
        <div className="pt-hbtn">
          {d.passGuest ? <Link className="pt-b-w" href={`/portal/${event.slug}/pass`}><Ico n="qr" size={18} /> Open my check-in pass</Link> : null}
          {online ? <a className="pt-b-w" href={online} target="_blank" rel="noopener noreferrer"><Ico n="arrow" size={18} /> Open the online link</a> : null}
          {cal ? <a className="pt-b-g" href={cal} target="_blank" rel="noreferrer"><Ico n="cal" size={18} /> Add to calendar</a> : null}
        </div>
      </div>
      {ev.starts_at && cd && !cd.past && !cd.live ? (
        <div className="pt-count">
          <div className="pt-cn-k">Starts in</div>
          <Ticker target={ev.starts_at} now={Date.now()} />
          <div className="pt-cn-f">{next ? `Your first stop: ${next.title}${next.starts_at ? ` on ${new Date(next.starts_at).toLocaleDateString('en-IN', { timeZone: tz, weekday: 'short', day: 'numeric', month: 'short' })}` : ''}` : 'We look forward to seeing you'}</div>
        </div>
      ) : cd ? (
        <div className="pt-count pt-count-text"><div className="pt-cn-k">{cd.live ? 'Right now' : 'Event'}</div><div className="pt-cn-big">{cd.text}</div></div>
      ) : null}
    </section>
  );
}

// One row of a timeline: time, round icon, card. Used on the Overview, the Itinerary and the Agenda.
export function TimelineItem({ x, tz, isNext = false }) {
  const tone = toneOf(x.type);
  const b = x.booking;
  const hasDriver = b && b.kind === 'cab' && (b.driver_name || b.driver_phone || b.vehicle_no);
  return (
    <div className={`pt-tli pt-${tone}${b ? ` bk-${b.kind}` : ''}`}>
      <div className="pt-tt">{x.starts_at ? timeOnly(x.starts_at, tz) : ''}</div>
      <span className="pt-tdot"><Ico n={iconOf(x.type)} size={16} sw={2} /></span>
      <div className="pt-tc">
        <div className="pt-tc-h">
          <b>{x.title}</b>
          <span className="pt-tc-tags">
            {x.type !== 'session' && !b ? <span className="pt-tag">{TYPE_LABEL[x.type] || 'Item'}</span> : null}
            {b && b.status && b.status !== 'booked' ? <span className={`pt-pill pt-${statusTone(b.status)}`}>{statusText(b.status)}</span> : null}
            {isNext ? <span className="pt-nextr">NEXT UP</span> : null}
          </span>
        </div>
        {x.location ? <div className="pt-tc-s"><Ico n="pin" size={14} /> {x.location}</div> : null}
        {b && b.kind === 'cab' && (b.from_place || b.to_place) ? <div className="pt-tc-s"><Ico n="pin" size={14} /> {b.from_place || '…'} → {b.to_place || '…'}</div> : null}
        {b && b.kind === 'flight' && (b.from_place || b.to_place) ? <div className="pt-tc-s"><Ico n="plane" size={14} /> {b.from_place || '…'} → {b.to_place || '…'}</div> : null}
        {b && b.reference ? <div className="pt-tc-s">{b.kind === 'flight' ? 'PNR' : 'Reference'} <b>{b.reference}</b></div> : null}
        {hasDriver ? (
          <div className="pt-tc-drv">
            <span className="pt-dav pt-dav-s">{initials(b.driver_name || 'D')}</span>
            <span className="pt-tc-dn"><b>{b.driver_name || 'Driver'}</b>{b.vehicle_no ? <span className="pt-plate pt-plate-s">{b.vehicle_no}</span> : null}</span>
            <CallButtons phone={b.driver_phone} name={b.driver_name || 'driver'} />
          </div>
        ) : null}
        {x.notes ? <div className="pt-tc-n">{x.notes}</div> : null}
        {b && b.details ? <div className="pt-tc-n">{b.details}</div> : null}
      </div>
    </div>
  );
}

// A person to contact, with their numbers and one-tap buttons.
export function ContactCard({ c, tag, tone = 'ind', note }) {
  return (
    <div className="pt-cc">
      <div className="pt-cc-t"><span className={`pt-tpill pt-${tone}`}>{tag}</span></div>
      <div className="pt-cc-p"><span className="pt-hav pt-hav-l">{initials(c.name)}</span><div><h3>{c.name}</h3><small>{[c.category, c.role_title].filter(Boolean).join(' · ')}</small></div></div>
      {c.phone ? <a className="pt-cc-i" href={telHref(c.phone)}><Ico n="phone" size={16} /> {c.phone}</a> : null}
      {c.email ? <a className="pt-cc-i" href={`mailto:${c.email}`}><Ico n="mail" size={16} /> {c.email}</a> : null}
      {note ? <div className="pt-cc-i pt-plain"><Ico n="clock" size={16} /> {note}</div> : null}
      <CallButtons phone={c.phone} whatsapp={c.whatsapp} name={c.name} />
    </div>
  );
}
