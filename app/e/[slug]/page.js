import { notFound } from 'next/navigation';
import Link from 'next/link';
import Shell from '@/components/Shell.js';
import Logo from '@/components/Logo.js';
import { Alert } from '@/components/ui.js';
import { registerForEvent } from '@/app/actions/register.js';
import RegFields, { AcceptBox } from '@/components/RegFields.js';
import { loadFields, loadFormSettings } from '@/lib/formfields.js';
import { eventFeatures } from '@/lib/features.js';
import { db } from '@/lib/db.js';
import { venuesOf } from '@/lib/venues.js';
import { publicSections } from '@/lib/sections.js';
import { publicContent, taglinesOf } from '@/lib/pagecontent.js';
import { formatOf, whereText } from '@/lib/format.js';
import { calendarLink, countdown, coverAbs, coverOf, dateText, formatBadge, kindLabel, mapsLink, paletteFor, parseAgenda, seatInfo } from '@/lib/publicpage.js';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }) {
  const { slug } = await params;
  const e = await db.one(`select title, description, cover_url from events where slug = $1 and status in ('open','closed') and deleted_at is null`, [slug]);
  if (!e) return {};
  const cover = coverAbs(e);
  return {
    title: `${e.title} · Eventora`,
    description: String(e.description ?? '').slice(0, 160),
    openGraph: { title: e.title, description: String(e.description ?? '').slice(0, 160), ...(cover ? { images: [cover] } : {}) },
  };
}

// Small line icons for the key facts.
const ICONS = {
  when: <path d="M7 3v3M17 3v3M4 9h16M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z" />,
  where: <path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21zM12 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z" />,
  how: <path d="M3 6h18v11H3zM8 21h8M12 17v4" />,
  seats: <path d="M16 20v-1.500a3.5 3.5 0 0 0-3.5-3.500h-5A3.5 3.5 0 0 0 4 18.500V20M10 12a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM20 20v-1.500a3.5 3.5 0 0 0-2.5-3.350M15.5 5.150a3.5 3.5 0 0 1 0 6.7" />,
};
const Icon = ({ name }) => (
  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{ICONS[name]}</svg>
);

// The artwork behind the title when an event has no cover picture: soft glows, rings and a dotted grid.
function CoverArt() {
  return (
    <svg className="ev-art" viewBox="0 0 1200 520" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <pattern id="evdots" width="26" height="26" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1.6" fill="#fff" fillOpacity=".22" /></pattern>
      </defs>
      <rect width="1200" height="520" fill="url(#evdots)" />
      <circle cx="1010" cy="120" r="210" fill="var(--c3)" fillOpacity=".34" />
      <circle cx="1010" cy="120" r="150" fill="none" stroke="#fff" strokeOpacity=".28" strokeWidth="2" />
      <circle cx="1010" cy="120" r="260" fill="none" stroke="#fff" strokeOpacity=".16" strokeWidth="2" />
      <circle cx="120" cy="470" r="190" fill="#fff" fillOpacity=".10" />
      <circle cx="610" cy="560" r="230" fill="var(--c3)" fillOpacity=".22" />
      <path d="M0 420 C 240 340, 420 500, 700 420 S 1040 330, 1200 400 V520 H0Z" fill="#000" fillOpacity=".14" />
    </svg>
  );
}

// Small icons for a speaker's links (Tabler brand icons, and the Lucide globe for a website).
const SOCIAL = {
  linkedin_url: { label: 'LinkedIn', paths: ['M8 11v5', 'M8 8v.01', 'M12 16v-5', 'M16 16v-3a2 2 0 1 0 -4 0', 'M3 7a4 4 0 0 1 4 -4h10a4 4 0 0 1 4 4v10a4 4 0 0 1 -4 4h-10a4 4 0 0 1 -4 -4l0 -10'] },
  x_url: { label: 'X', paths: ['M4 4l11.733 16h4.267l-11.733 -16l-4.267 0', 'M4 20l6.768 -6.768m2.46 -2.46l6.772 -6.772'] },
  instagram_url: { label: 'Instagram', paths: ['M3 7a4 4 0 0 1 4 -4h10a4 4 0 0 1 4 4v10a4 4 0 0 1 -4 4h-10a4 4 0 0 1 -4 -4l0 -10', 'M8.5 12a3.5 3.5 0 1 0 7 0a3.5 3.5 0 0 0 -7 0', 'M17 7v.01'] },
  website_url: { label: 'Website', paths: ['M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20', 'M2 12h20'], circle: true },
};
const SocialIcon = ({ k }) => (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {SOCIAL[k].circle ? <circle cx="12" cy="12" r="10" /> : null}
    {SOCIAL[k].paths.map((d) => <path key={d} d={d} />)}
  </svg>
);

const initials = (n) => String(n ?? '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('') || '?';

export default async function EventPage({ params, searchParams }) {
  const { slug } = await params;
  const sp = await searchParams;
  const event = await db.one(`select * from events where slug = $1 and status in ('open','closed') and deleted_at is null`, [slug]);
  if (!event) notFound();
  const contacts = await db.rows('select * from event_contacts where event_id = $1 and show_public order by position', [event.id]);
  const taken = await db.one(`select count(*)::int as n from registrations where event_id = $1 and status not in ('cancelled','rejected')`, [event.id]);
  const open = event.status === 'open';
  const fields = open ? await loadFields(event.id, await eventFeatures(event.id)) : [];
  const formSettings = open ? await loadFormSettings(event.id) : null;

  const palette = paletteFor(event.slug);
  const cover = coverOf(event);
  const when = dateText(event);
  const where = whereText(event);
  const fmtKey = formatOf(event.format);
  const venue = String(event.venue ?? '').trim();
  // How many places are left is shown only when the team switched it on for this event (Details tab).
  const seats = event.show_places ? seatInfo(event.capacity, taken?.n) : null;
  const soon = countdown(event);
  const agenda = parseAgenda(event.agenda);
  const calendar = calendarLink(event, fmtKey === 'online' ? 'Online' : venue);
  // One or more venues. With one, the key-facts strip links to its map; with several, each venue in the Venue section has its own map link.
  const venueList = fmtKey === 'online' ? [] : await venuesOf(db, event);
  const mapOne = String(event.map_url ?? '').trim();
  const map = venueList.length === 1 ? (mapOne || mapsLink(venueList[0])) : '';
  const extraSections = await publicSections(db, event.id);
  const extra = await publicContent(db, event.id);
  const taglines = taglinesOf(event.taglines);

  return (
    <Shell bare>
      <section className="ev-hero" style={{ '--c1': palette.a, '--c2': palette.b, '--c3': palette.c }}>
        {cover ? <img className="ev-cover" src={cover} alt="" /> : <CoverArt />}
        <div className="ev-shade" />
        <div className="ev-in ev-hero-in">
          <div className="ev-tags">
            <span className="ev-chip">{kindLabel(event)}</span>
            <span className="ev-chip ghost">{formatBadge(event)}</span>
            {soon && !soon.past ? <span className={`ev-chip ghost${soon.soon || soon.live ? ' hot' : ''}`}>{soon.text}</span> : null}
          </div>
          <h1>{event.title}</h1>
          {taglines.length ? <ul className="ev-taglines">{taglines.map((t, i) => <li key={i}>{t}</li>)}</ul> : null}
          <div className="ev-cta">
            {open ? <a className="btn ev-go" href="#register">Register now</a> : <span className="ev-chip ghost">Registration is closed</span>}
            {calendar ? <a className="btn ev-ghost" href={calendar} target="_blank" rel="noopener noreferrer">Add to calendar</a> : null}
          </div>
        </div>
      </section>

      <div className="ev-in">
        <div className={`ev-facts${event.show_places ? '' : ' three'}`}>
          <div className="ev-fact"><span className="ev-ico"><Icon name="when" /></span><div><small>When</small><b>{when.big}</b>{when.small ? <span>{when.small}</span> : null}</div></div>
          <div className="ev-fact"><span className="ev-ico"><Icon name="where" /></span><div><small>Where</small><b>{where}</b>{map ? <a href={map} target="_blank" rel="noopener noreferrer">View on map</a> : null}</div></div>
          <div className="ev-fact"><span className="ev-ico"><Icon name="how" /></span><div><small>Format</small><b>{formatBadge(event)}</b>{fmtKey !== 'offline' ? <span>Link sent after you register</span> : <span>{kindLabel(event)}</span>}</div></div>
          {event.show_places ? (
            <div className="ev-fact"><span className="ev-ico"><Icon name="seats" /></span><div><small>Places</small>
              {seats ? <><b>{seats.left > 0 ? `${seats.left} left` : 'All taken'}</b><span>of {seats.cap} places</span></> : <><b>Open to all</b><span>No fixed limit</span></>}</div></div>
          ) : null}
        </div>

        <Alert error={sp.error} />
        {sp.registered && sp.pending ? (
          <p className="alert ok ev-note">
            Thank you. We have your registration and will email you once it is accepted. You can <Link href="/login">log in</Link> any time to see its status.
          </p>
        ) : sp.registered ? (
          <p className="alert ok ev-note">
            You are registered. We have emailed your login details. <Link href="/login">Log in</Link> with them to open your portal.
          </p>
        ) : null}

        <div className="ev-grid">
          <div className="ev-main">
            <section className="ev-sec">
              <h2>About this event</h2>
              <div className="ev-about">{event.description || 'Details will be shared soon.'}</div>
            </section>

            {agenda.length > 0 ? (
              <section className="ev-sec">
                <h2>Agenda</h2>
                <ol className={`ev-time${agenda.some((r) => r.time && /[-–—]/.test(r.time)) ? ' wide' : ''}`}>
                  {agenda.map((r, i) => r.heading ? (
                    <li key={i} className="ev-day">{r.heading}</li>
                  ) : (
                    <li key={i} className="ev-slot">
                      <span className="ev-at">{r.time}</span>
                      <span className="ev-dot" aria-hidden="true" />
                      <div><b>{r.title}</b>{r.who ? <span>{r.who}</span> : null}</div>
                    </li>
                  ))}
                </ol>
              </section>
            ) : null}

            {extraSections.map((sec) => (
              <section className="ev-sec" key={sec.id}>
                <h2>{sec.title}</h2>
                <div className="ev-about">{sec.body}</div>
              </section>
            ))}

            {extra.speakers.length ? (
              <section className="ev-sec" id="speakers">
                <h2>Speakers</h2>
                <ul className="ev-spk">
                  {extra.speakers.map((sp) => {
                    const links = Object.keys(SOCIAL).filter((k) => sp[k]);
                    return (
                      <li key={sp.id}>
                        <div className="ev-spk-pic">{sp.show_image && sp.has_image ? <img src={`/e/${event.slug}/speaker/${sp.id}?v=${new Date(sp.image_at).getTime()}`} alt={sp.name} loading="lazy" /> : <span className="ev-spk-ini" aria-hidden="true">{initials(sp.name)}</span>}</div>
                        <div className="ev-spk-body">
                          <b>{sp.name}</b>
                          {sp.role ? <em>{sp.role}</em> : null}
                          {sp.bio ? <p>{sp.bio}</p> : null}
                          {links.length ? (
                            <div className="ev-spk-links">
                              {links.map((k) => <a key={k} href={sp[k]} target="_blank" rel="noopener noreferrer nofollow" aria-label={`${sp.name} on ${SOCIAL[k].label}`.replace(' on Website', ' website')} title={SOCIAL[k].label}><SocialIcon k={k} /></a>)}
                            </div>
                          ) : null}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ) : null}

            {extra.cards.length ? (
              <section className="ev-sec ev-cardsec" id="highlights">
                {extra.cardsHeading ? <h2>{extra.cardsHeading}</h2> : null}
                <div className="ev-cards">
                  {extra.cards.map((c) => {
                    const pic = c.show_image && c.has_image;
                    return (
                      <article key={c.id} className={`ev-card${pic ? ' has-img' : ''}`}>
                        {pic ? <img className="ev-card-img" src={`/e/${event.slug}/card/${c.id}?v=${new Date(c.image_at).getTime()}`} alt="" loading="lazy" /> : null}
                        <h3>{c.title}</h3>
                        {c.body ? <p>{c.body}</p> : null}
                      </article>
                    );
                  })}
                </div>
              </section>
            ) : null}

            {venueList.length ? (
              <section className="ev-sec">
                <h2>{venueList.length > 1 ? 'Venues' : 'Venue'}</h2>
                {venueList.map((v) => (
                  <div className="ev-venue" key={v} style={venueList.length > 1 ? { marginBottom: 10 } : undefined}>
                    <div className="ev-pin"><Icon name="where" /></div>
                    <div><b>{v}</b>{venueList.length === 1 ? <span className="muted small">{fmtKey === 'hybrid' ? 'You can also join online. The link is sent after you register.' : 'Directions are one tap away on your phone.'}</span> : null}</div>
                    <a className="btn secondary small" href={venueList.length === 1 && mapOne ? mapOne : mapsLink(v)} target="_blank" rel="noopener noreferrer">Open in Maps</a>
                  </div>
                ))}
                {venueList.length > 1 ? <p className="muted small" style={{ margin: '4px 0 0' }}>{fmtKey === 'hybrid' ? 'You can also join online. The link is sent after you register. ' : ''}Directions are one tap away on your phone.</p> : null}
              </section>
            ) : null}

            {extra.faqs.length ? (
              <section className="ev-sec" id="faqs">
                <h2>Questions and answers</h2>
                <div className="ev-faq">
                  {extra.faqs.map((f) => (
                    <details key={f.id}>
                      <summary>{f.question}</summary>
                      <p>{f.answer}</p>
                    </details>
                  ))}
                </div>
              </section>
            ) : null}

            {contacts.length > 0 ? (
              <section className="ev-sec">
                <h2>Need help?</h2>
                <div className="ev-people">
                  {contacts.map((c) => (
                    <div key={c.id} className="ev-person">
                      <span className="ev-av">{initials(c.name)}</span>
                      <div>
                        {c.category ? <em className="ev-cat">{c.category}</em> : null}
                        <b>{c.name}</b>
                        {c.role_title ? <span className="muted small">{c.role_title}</span> : null}
                        {c.phone ? <a className="small" href={`tel:${String(c.phone).replace(/[^+\d]/g, '')}`}>{c.phone}</a> : null}
                        {c.email ? <a className="small" href={`mailto:${c.email}`}>{c.email}</a> : null}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            ) : null}
          </div>

          <aside className="ev-side" id="register">
            {open ? (
              <form action={registerForEvent} className="ev-reg">
                <h2>Reserve your place</h2>
                {seats ? (
                  <div className="ev-seats">
                    <div className="ev-bar"><i style={{ width: `${seats.pct}%` }} /></div>
                    <span className={seats.few ? 'few' : ''}>{seats.left > 0 ? (seats.few ? `Hurry, only ${seats.left} places left` : `${seats.left} of ${seats.cap} places left`) : 'All places are taken'}</span>
                  </div>
                ) : <p className="muted small" style={{ margin: '0 0 .4rem' }}>Free to join. It takes a minute.</p>}
                {event.approval_required ? <p className="ev-review small">The organisers review each registration. You get an email once yours is accepted.</p> : null}
                <input type="hidden" name="slug" value={event.slug} />
                <RegFields fields={fields} />
                <AcceptBox settings={formSettings} />
                <button className="ev-submit">{formSettings.button_text}</button>
                <p className="muted small ev-fine">{event.approval_required ? 'We email your login details once the organisers accept your registration.' : 'We email your login details to this address as soon as you register.'}</p>
              </form>
            ) : (
              <div className="ev-reg ev-closed">
                <h2>Registration is closed</h2>
                <p className="muted">Registration for this event is closed. If you have already registered, you can <Link href="/login">log in</Link> to your portal.</p>
              </div>
            )}
          </aside>
        </div>
      </div>

      <footer className="ev-foot">
        <span>Hosted on</span> <Link href="/" className="brand"><Logo size={22} /></Link>
      </footer>
      {open ? <a className="ev-sticky" href="#register">Register now</a> : null}
    </Shell>
  );
}
