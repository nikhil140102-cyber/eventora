import { redirect } from 'next/navigation';
import Link from 'next/link';
import Shell from '@/components/Shell.js';
import CountUp from '@/components/CountUp.js';
import PublicMotion from '@/components/PublicMotion.js';
import { db } from '@/lib/db.js';
import { formatOf, whereText } from '@/lib/format.js';
import { getCurrentUser, homePathFor } from '@/lib/auth.js';
import { countdown, coverOf, dateText, formatBadge, kindLabel, paletteFor, seatInfo } from '@/lib/publicpage.js';

export const dynamic = 'force-dynamic';

const part = (d, tz, opt) => new Date(d).toLocaleDateString('en-IN', { timeZone: tz || 'Asia/Kolkata', ...opt });
const FILTERS = [
  { key: 'all', label: 'All events' },
  { key: 'offline', label: 'In person' },
  { key: 'online', label: 'Online' },
  { key: 'hybrid', label: 'In person + online' },
];

// Small line icons used on the cards.
const ICONS = {
  when: <path d="M7 3v3M17 3v3M4 9h16M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z" />,
  where: <path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21zM12 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z" />,
  go: <path d="M5 12h14M13 6l6 6-6 6" />,
  spark: <path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z" />,
};
const Icon = ({ name, size = 16 }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{ICONS[name]}</svg>
);

// The artwork behind a card or the banner when an event has no cover picture: soft glows, rings and a dotted grid.
function Art({ id }) {
  return (
    <svg className="hm-art" viewBox="0 0 1200 520" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <pattern id={`dots-${id}`} width="26" height="26" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1.6" fill="#fff" fillOpacity=".22" /></pattern>
      </defs>
      <rect width="1200" height="520" fill={`url(#dots-${id})`} />
      <circle cx="1010" cy="120" r="210" fill="var(--c3)" fillOpacity=".34" />
      <circle cx="1010" cy="120" r="150" fill="none" stroke="#fff" strokeOpacity=".28" strokeWidth="2" />
      <circle cx="1010" cy="120" r="260" fill="none" stroke="#fff" strokeOpacity=".16" strokeWidth="2" />
      <circle cx="120" cy="470" r="190" fill="#fff" fillOpacity=".10" />
      <circle cx="610" cy="560" r="230" fill="var(--c3)" fillOpacity=".22" />
      <path d="M0 420 C 240 340, 420 500, 700 420 S 1040 330, 1200 400 V520 H0Z" fill="#000" fillOpacity=".14" />
    </svg>
  );
}

const pal = (e) => { const p = paletteFor(e.slug); return { '--c1': p.a, '--c2': p.b, '--c3': p.c }; };

function Seats({ e }) {
  const s = seatInfo(e.capacity, e.taken);
  if (!s) return null;
  if (s.left === 0) return <span className="hm-seat full">Fully booked</span>;
  if (s.few) return <span className="hm-seat few">Only {s.left} {s.left === 1 ? 'place' : 'places'} left</span>;
  return null;
}

function Badge({ e }) {
  return (
    <span className="pc-date">
      {e.starts_at ? <><b>{part(e.starts_at, e.timezone, { day: 'numeric' })}</b><i>{part(e.starts_at, e.timezone, { month: 'short' })}</i></> : <><b>TBA</b><i>soon</i></>}
    </span>
  );
}

// Layout that always fills the three-column grid: the first card is wide when the count would leave a gap.
const spanFor = (n, i) => (i === 0 ? (n % 3 === 1 ? 3 : n % 3 === 2 ? 2 : 1) : 1);

// Before login the home page shows the open events: a banner with the next events floating beside the title, a ticker, then a poster for each event.
// Signed-in people go straight to their own home. Public event pages (/e/<slug>) stay open so registration links keep working.
export default async function Home({ searchParams }) {
  const user = await getCurrentUser();
  if (!user) {
    const sp = await searchParams;
    const events = await db.rows(
      `select e.slug, e.title, e.description, e.venue, e.format, e.starts_at, e.ends_at, e.timezone, e.cover_url, e.kind, e.kind_other, e.capacity,
              (select count(*)::int from registrations r where r.event_id = e.id and r.status not in ('cancelled','rejected')) as taken
         from events e where e.status = 'open' and e.deleted_at is null order by e.starts_at nulls last, e.title`
    );
    // The format filter only shows when the events differ in how they are held.
    const kinds = new Set(events.map((e) => formatOf(e.format)));
    const filters = FILTERS.filter((f) => f.key === 'all' || kinds.has(f.key));
    const showFilters = events.length > 1 && filters.length > 2;
    const want = showFilters && filters.some((f) => f.key === sp?.format) ? sp.format : 'all';
    const shown = want === 'all' ? events : events.filter((e) => formatOf(e.format) === want);
    const upcoming = events.filter((e) => !countdown(e)?.past);
    const floating = (upcoming.length ? upcoming : events).slice(0, 3);
    const next = upcoming.find((e) => e.starts_at);
    const nextWhen = next ? part(next.starts_at, next.timezone, { day: 'numeric', month: 'short' }) : '';
    const ticker = events.map((e) => (formatOf(e.format) === 'online' ? `${e.title}  ·  Online` : `${e.title}  ·  ${whereText(e)}`));

    return (
      <Shell bare>
        <PublicMotion />
        <section className="hx">
          <div className="hx-aurora" aria-hidden="true"><i /><i /><i /><b /></div>
          <div className="hm-in hx-in">
            <div className="hx-copy">
              <span className="hx-pill"><i className="hx-live" />{events.length > 0 ? `${events.length} ${events.length === 1 ? 'event' : 'events'} open for registration` : 'Eventora events'}</span>
              <h1 aria-label="Find your next event">
                <span className="w" style={{ '--i': 0 }}>Find</span> <span className="w" style={{ '--i': 1 }}>your</span> <span className="w" style={{ '--i': 2 }}>next</span> <span className="w grad" style={{ '--i': 3 }}>event.</span>
              </h1>
              <p>See what is coming up, read the full details and register in a minute. Everything for the day is sent to you afterwards.</p>
              <div className="hx-cta">
                {events.length > 0 ? <a className="hx-btn solid" href="#events">Browse events <Icon name="go" size={18} /></a> : null}
                <Link className="hx-btn go" href="/login">Log in <Icon name="go" size={18} /></Link>
              </div>
              {events.length > 0 ? (
                <ul className="hx-stats">
                  <li><b><CountUp value={events.length} /></b><span>{events.length === 1 ? 'event' : 'events'} open</span></li>
                  {nextWhen ? <li><b>{nextWhen}</b><span>next event</span></li> : null}
                  <li><b>1 min</b><span>to register</span></li>
                </ul>
              ) : null}
            </div>
            {floating.length > 0 ? (
              <div className="hx-stack">
                {floating.map((e, i) => (
                  <Link key={e.slug} href={`/e/${e.slug}`} data-fx="1" className="hx-mini" style={{ ...pal(e), '--i': i }}>
                    <span className="hx-mini-pic">{coverOf(e) ? <img src={coverOf(e)} alt="" /> : <Art id={`m${i}`} />}<Badge e={e} /></span>
                    <span className="hx-mini-txt"><strong>{e.title}</strong><small>{whereText(e)}</small></span>
                  </Link>
                ))}
              </div>
            ) : null}
          </div>
          {ticker.length > 0 ? (
            <div className="hx-ticker" aria-hidden="true">
              <div className="hx-track">
                {[0, 1].map((k) => <span key={k}>{ticker.concat(ticker).map((t, i) => <em key={i}><Icon name="spark" size={14} />{t}</em>)}</span>)}
              </div>
            </div>
          ) : null}
        </section>

        <div className="hm-in hm-body" id="events">
          {events.length === 0 ? (
            <div className="hm-empty rv">
              <span className="hm-empty-ico"><Icon name="when" size={30} /></span>
              <h2>No events are open right now</h2>
              <p>New events appear here as soon as registration opens. Please check back soon, or log in if you already have an account.</p>
              <Link className="btn" href="/login">Log in</Link>
            </div>
          ) : (
            <>
              <div className="pc-head rv">
                <div>
                  <span className="pc-eyebrow">Open for registration</span>
                  <h2>{want === 'all' ? 'Upcoming events' : filters.find((f) => f.key === want).label}</h2>
                </div>
                {showFilters ? (
                  <nav className="hm-filters" aria-label="Filter events">
                    {filters.map((f) => (
                      <Link key={f.key} href={f.key === 'all' ? '/#events' : `/?format=${f.key}#events`} className={f.key === want ? 'on' : ''} aria-current={f.key === want ? 'true' : undefined} scroll={false}>{f.label}</Link>
                    ))}
                  </nav>
                ) : null}
              </div>

              <div className="pc-grid">
                {shown.map((e, i) => {
                  const cd = countdown(e);
                  const when = dateText(e);
                  const span = spanFor(shown.length, i);
                  return (
                    <Link key={e.slug} href={`/e/${e.slug}`} data-fx="1" className={`pc rv span-${span}`} style={{ ...pal(e), '--rd': `${(i % 3) * 80}ms` }}>
                      <span className="pc-bg">{coverOf(e) ? <img src={coverOf(e)} alt="" /> : <Art id={`c${i}`} />}</span>
                      <span className="pc-shade" />
                      <span className="pc-glow" />
                      <span className="pc-top">
                        <Badge e={e} />
                        <span className="pc-kind">{kindLabel(e)}</span>
                      </span>
                      <span className="pc-bot">
                        <span className="pc-chips">
                          <em>{formatBadge(e)}</em>
                          {cd && !cd.past ? <em className={cd.soon || cd.live ? 'hot' : ''}>{cd.text}</em> : null}
                          <Seats e={e} />
                        </span>
                        <strong>{e.title}</strong>
                        <span className="pc-facts">
                          <span><Icon name="when" size={15} />{when.big}{when.small ? ` · ${when.small}` : ''}</span>
                          <span><Icon name="where" size={15} />{whereText(e)}</span>
                        </span>
                        {e.description ? <span className="pc-desc">{e.description}</span> : null}
                        <span className="pc-go">View details and register <Icon name="go" size={16} /></span>
                      </span>
                    </Link>
                  );
                })}
              </div>
            </>
          )}

          <div className="hx-band rv">
            <div><h3>Already registered?</h3><p>Log in to see your pass, your schedule and everything for the day.</p></div>
            <Link className="hx-btn solid" href="/login">Log in <Icon name="go" size={18} /></Link>
          </div>
        </div>
      </Shell>
    );
  }
  if (user.must_change_password) redirect('/change-password');
  const path = await homePathFor(user.id);
  if (path !== '/') redirect(path);
  return (
    <Shell>
      <div className="card narrow">
        <h1>No access yet</h1>
        <p className="muted">You are signed in, but your account has no events or tools assigned. Ask an organiser to add you.</p>
      </div>
    </Shell>
  );
}
