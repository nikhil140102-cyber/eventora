import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import Dash from '@/components/Dash.js';
import { Alert, Badge, PageHead } from '@/components/ui.js';
import { getCurrentUser, requireUser } from '@/lib/auth.js';
import { can } from '@/lib/permissions.js';
import { db } from '@/lib/db.js';
import { fmt, whereText } from '@/lib/format.js';
import { FEATURES, eventFeatures } from '@/lib/features.js';
import { pendingCount } from '@/lib/requests.js';

// [path, label, module that must be on for the tab to show (or null), permission needed to see it (or null)]
const TABS = [
  ['', 'Details', null, null],
  ['setup', 'Setup', null, 'event.setup'],
  ['plan', 'Plan', 'plan', 'plan.manage'],
  ['checklist', 'Checklist', 'checklist', 'plan.manage'],
  ['registrations', 'Registrations', null, 'registration.view'],
  ['guests', 'Guests', null, 'guest.view'],
  ['hosts', 'Hosts', null, 'guest.view'],
  ['itinerary', 'Itinerary', ['itinerary', 'cab', 'flight', 'hotel', 'meals'], 'itinerary.manage'],
  ['stalls', 'Stalls', 'stalls', 'itinerary.manage'],
  ['documents', 'Documents', 'documents', 'document.review'],
  ['contacts', 'Contacts', 'support', 'contact.manage'],
  ['requests', 'Requests', null, 'request.manage'],
  ['polls', 'Polls', 'polls', null],
  ['feedback', 'Feedback', 'feedback', null],
  ['email', 'Email', null, 'email.send'],
];

// Cab, Flight and Hotel live inside the Itinerary tab. Their pages keep their own addresses; this is the menu that joins them to it.
// [key, label, module that must be on, path under the event]
// The Flight & hotel options page and the Cab list & quotes page are not in this menu; they open from the buttons on the Flight, Stay & hotel and Cab pages.
const ITINERARY_MENU = [
  ['all', 'All', ['cab', 'flight', 'hotel'], 'travel?view=all'], // every cab, flight and stay entry in one list; shown when at least two of the three are on
  ['cab', 'Cab', 'cab', 'travel?view=cab'],
  ['flight', 'Flight', 'flight', 'travel?view=flight'],
  ['hotel', 'Stay & hotel', 'hotel', 'travel?view=hotel'],
  ['schedule', 'Schedule', 'itinerary', 'itinerary'],
  ['meals', 'Meals', 'meals', 'meals'],
];
// Pages that are reached from that menu, and the modules that allow them.
const SUB_PAGES = { travel: ['cab', 'flight', 'hotel'], hotel: ['hotel_flight'], cab: ['cab'], meals: ['meals'] };
const anyOn = (features, f) => (Array.isArray(f) ? f.some((x) => features.has(x)) : features.has(f));

// Hidden fields every event form sends so the action knows the event and which tab to return to.
export function Hid({ eventId, tab = '', id, extra = {} }) {
  return (
    <>
      <input type="hidden" name="event_id" value={eventId} />
      <input type="hidden" name="tab" value={tab} />
      {id ? <input type="hidden" name="id" value={id} /> : null}
      {Object.entries(extra).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
    </>
  );
}

// Loads the event for an admin page and checks access. Call it first, then query the tab's data.
export async function loadAdminEvent(slug, need) {
  const user = await requireUser();
  const event = await db.one('select * from events where slug = $1 and deleted_at is null', [slug]);
  if (!event) notFound();
  if (!(await can(user.id, 'event.edit', event.id))) redirect('/forbidden');
  if (need && !(await can(user.id, need, event.id))) redirect('/forbidden');
  return { user, event };
}

// Frame for every tab of an event in the admin area: header, tabs and alerts around the tab content.
export default async function EventFrame({ event, tab = '', sp = {}, children }) {
  const features = await eventFeatures(event.id);
  const me = await getCurrentUser();
  const perms = [...new Set([...TABS.map((t) => t[3]), 'travel.manage'].filter(Boolean))];
  const shown = new Set((await Promise.all(perms.map(async (p) => ((me && (await can(me.id, p, event.id))) ? p : null)))).filter(Boolean));
  const base = `/admin/events/${event.slug}`;
  // Requests from guests and clients that nobody has answered yet: shown as a small number on the Requests tab.
  const waiting = shown.has('request.manage') ? await pendingCount(event.id) : 0;
  // A module that is switched off for this event has no tab; opening its address sends you to Setup to turn it back on.
  const gate = TABS.find(([k]) => k === tab);
  if (gate && gate[2] && !anyOn(features, gate[2])) {
    const f = FEATURES.find((x) => x.key === (Array.isArray(gate[2]) ? gate[2][0] : gate[2]));
    redirect(`${base}/setup?error=${encodeURIComponent(`${f ? f.label : gate[1]} is switched off for this event. Turn it on below to use the ${gate[1]} tab.`)}`);
  }
  if (SUB_PAGES[tab] && !anyOn(features, SUB_PAGES[tab])) {
    redirect(`${base}/setup?error=${encodeURIComponent(tab === 'meals' ? 'Meals is switched off for this event. Turn it on below to use it in the Itinerary tab.' : 'Cab, Flight and Hotel are switched off for this event. Turn on the one you need below to use it in the Itinerary tab.')}`);
  }
  const inItinerary = tab === 'itinerary' || Boolean(SUB_PAGES[tab]);
  const menu = ITINERARY_MENU.filter(([, , f, path]) => (Array.isArray(f) ? f.filter((x) => features.has(x)).length > 1 : features.has(f)) && (['itinerary', 'meals'].includes(path) ? shown.has('itinerary.manage') : shown.has('travel.manage')));
  const firstBooking = ['cab', 'flight', 'hotel'].find((k) => features.has(k)) || 'cab';
  const landing = ['cab', 'flight', 'hotel'].some((k) => features.has(k)) && shown.has('travel.manage') ? `travel?view=${firstBooking}` : features.has('itinerary') || !features.has('meals') ? 'itinerary' : 'meals';
  const activeMenu = tab === 'itinerary' ? 'schedule' : tab === 'meals' ? 'meals' : tab === 'travel' ? (['all', 'cab', 'flight', 'hotel'].includes(sp.view) ? sp.view : firstBooking) : tab === 'hotel' ? 'options' : tab === 'cab' ? 'cabs' : '';
  return (
    <Dash active={`event:${event.slug}`}>
      <PageHead
        crumb={<><Link href="/admin/events">Events</Link> / {event.title}</>}
        title={<>{event.title} <Badge>{event.status}</Badge></>}
        sub={`${fmt(event.starts_at, event.timezone) || 'Date to be announced'} · ${whereText(event)}`}
      >
        {event.status === 'open' ? <Link className="btn secondary small" href={`/e/${event.slug}`}>Public page</Link> : null}
        <Link className="btn secondary small" href={`/staff/${event.slug}`}>Event-day view</Link>
        <Link className="btn secondary small" href={`/reception/${event.slug}`}>Registration desk</Link>
      </PageHead>
      <nav className="tabs">
        {TABS.filter(([, , f, perm]) => (!f || anyOn(features, f)) && (!perm || shown.has(perm))).map(([key, label]) => (
          <Link key={key} href={key === 'itinerary' ? `${base}/${landing}` : key ? `${base}/${key}` : base} className={`tab${key === tab || (key === 'itinerary' && inItinerary) ? ' act' : ''}`}>{label}{key === 'requests' && waiting > 0 ? <span className="tab-n" title="Waiting for an answer">{waiting}</span> : null}</Link>
        ))}
      </nav>
      {inItinerary && menu.length > 1 ? (
        <nav className="subtabs" aria-label="Itinerary, cab, flight and hotel">
          {menu.map(([key, label, , path]) => <Link key={key} href={`${base}/${path}`} className={`subtab${key === activeMenu ? ' act' : ''}`}>{label}</Link>)}
        </nav>
      ) : null}
      <Alert error={sp.error} notice={sp.notice} />
      {children}
    </Dash>
  );
}
