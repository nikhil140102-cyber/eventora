import { db } from './db.js';

// What an event manager can switch on or off for each event. `on` is the default for an event
// that has never been configured (so existing events keep behaving as before).
// Note: migrations 012 and 013 repeat the list of modules that are on by default (v_event_plan). Change both together.
// The order here is the order on the New event and Setup screens: the event's life from planning to afterwards. `group` is the heading each card sits under.
export const FEATURES = [
  { key: 'plan', group: 'Plan', label: 'Plan', on: true, note: 'Stages and tasks for the whole event (Plan, Promote, Run, Wrap up), with status, dates and who manages each task.' },
  { key: 'checklist', group: 'Plan', label: 'Checklist', on: true, note: 'The before the event / event day / after the event list from the manager\'s sheet. Switch on the Plan, the Checklist or both.' },
  { key: 'landing', group: 'Registration and guests', label: 'Landing page', on: true, note: 'The page where guests register, and the links to the sites that send registrations here.' },
  { key: 'guest_list', group: 'Registration and guests', label: 'Guest list', on: true, note: 'Who else is attending, as set by the guest-list visibility on the Details tab.' },
  { key: 'documents', group: 'Registration and guests', label: 'ID documents (hotel pre-check-in)', on: false, note: 'Guests upload an ID scan with their consent. Sensitive: see the privacy notes.' },
  { key: 'support', group: 'Registration and guests', label: 'Support contacts', on: true, note: 'A named contact per guest group, WhatsApp, and an escalation contact.' },
  { key: 'itinerary', group: 'Travel, stay and food', label: 'Itinerary', on: true, note: 'Pickups, transfers, sessions and a "what is next" card for each guest. Flights, hotels and meals appear in it only while their own module is on.' },
  { key: 'cab', group: 'Travel, stay and food', label: 'Cab', on: false, note: 'Part of the Itinerary. Cab bookings with driver details, the list of guests who need a cab for the vendor, and vendor quotes.' },
  { key: 'flight', group: 'Travel, stay and food', label: 'Flight', on: false, note: 'Part of the Itinerary. Flights for each guest or host, and flight options to compare and pick.' },
  { key: 'hotel', group: 'Travel, stay and food', label: 'Hotel', on: false, note: 'Part of the Itinerary. Hotel stays for each guest or host, and hotel options to compare and pick.' },
  { key: 'meals', group: 'Travel, stay and food', label: 'Meals', on: false, note: 'Breakfast, lunch, dinner and cocktails for each day, with the menu, place and dietary notes. Guests see their meals in the portal.' },
  { key: 'stalls', group: 'On the event day', label: 'Stalls', on: false, note: 'For exhibitions: every stall with its exhibitor, contact, size, zone and booking status.' },
  { key: 'polls', group: 'On the event day', label: 'Live polls', on: true, note: 'Polls guests vote in during the event.' },
  { key: 'media', group: 'On the event day', label: 'Pictures and videos', on: false, note: 'Switch on to put this event on the Photo wall: the photographer and the admin team pick it from the event list to upload photos and videos, and to filter by event. A page for guests to see them comes later.' },
  { key: 'wall', group: 'On the event day', label: 'Social wall (optional)', on: false, soon: true, note: 'A live wall of guest posts and photos. Coming soon: the switch is stored now.' },
  { key: 'feedback', group: 'After the event', label: 'Feedback', on: true, note: 'The feedback form guests fill in after the event.' },
  { key: 'budget', group: 'Money', label: 'Budget and expenses', hidden: true, on: true, note: 'Estimate the budget, record every expense with GST and who paid, and see the profit.' },
];

// 'travel' (bookings) and 'hotel_flight' (options) are the older names. They are worked out from Cab, Flight and Hotel, so tasks and pages
// that still ask for them keep working, and the older presets and templates that list them switch on Flight and Hotel.
const LEGACY = ['travel', 'hotel_flight'];
export const FEATURE_KEYS = [...FEATURES.map((f) => f.key), ...LEGACY];
const withLegacy = (set) => {
  if (set.has('travel') || set.has('hotel_flight')) { set.add('flight'); set.add('hotel'); }
  set.delete('travel'); set.delete('hotel_flight');
  return set;
};
const derive = (set) => {
  if (set.has('cab') || set.has('flight') || set.has('hotel')) set.add('travel');
  if (set.has('flight') || set.has('hotel')) set.add('hotel_flight');
  return set;
};

// The kinds of event Eventora offers. The kind only chooses which modules start switched on (the "recommended" set);
// every module can still be switched on or off for each event. `days` says whether the form asks for a number of days (many) or the event is one day (one).
// The keys 'evening' and 'mice' keep their old names in the database: they are the Evening cocktail dinner and the Offsite.
export const KINDS = [
  { key: 'evening', label: 'Evening cocktail dinner', days: 'one', hours: 4, features: ['landing', 'itinerary', 'guest_list', 'meals', 'media', 'support', 'feedback'] },
  { key: 'mice', label: 'Offsite', days: 'many', defaultDays: 2, features: ['landing', 'itinerary', 'cab', 'flight', 'hotel', 'meals', 'guest_list', 'documents', 'media', 'support', 'feedback', 'plan', 'checklist'] },
  { key: 'exhibition', label: 'Exhibition', days: 'many', defaultDays: 2, features: ['landing', 'itinerary', 'guest_list', 'stalls', 'documents', 'support', 'feedback', 'plan', 'checklist'] },
  { key: 'gathering', label: 'Large gathering (1-day party)', days: 'one', hours: 6, features: ['landing', 'itinerary', 'guest_list', 'media', 'support', 'feedback'] },
  { key: 'other', label: 'Others (please describe)', days: 'many', defaultDays: 1, features: ['landing', 'itinerary', 'guest_list', 'support', 'feedback'] },
];

// What the person typed for "Others" (empty for the other kinds).
export const kindOtherFrom = (formData, kind) => (kind === 'other' ? String(formData.get('kind_other') ?? '').trim().slice(0, 80) : '');

export const presetFor = (kind) => (KINDS.find((k) => k.key === kind) || KINDS[1]).features;

// The set of enabled feature keys for an event.
export async function eventFeatures(eventId) {
  const rows = await db.rows('select feature_key, enabled from event_features where event_id = $1', [eventId]);
  const set = new Set(FEATURES.filter((f) => f.on).map((f) => f.key));
  for (const r of rows) {
    if (LEGACY.includes(r.feature_key)) continue;
    if (r.enabled) set.add(r.feature_key);
    else set.delete(r.feature_key);
  }
  return derive(set);
}

export async function writeFeatures(t, eventId, keys) {
  const on = withLegacy(new Set(keys));
  for (const f of [...FEATURES, ...LEGACY.map((key) => ({ key }))]) {
    const isOn = LEGACY.includes(f.key) ? derive(new Set(on)).has(f.key) : on.has(f.key);
    await t.query(
      `insert into event_features (event_id, feature_key, enabled) values ($1,$2,$3)
       on conflict (event_id, feature_key) do update set enabled = excluded.enabled`,
      [eventId, f.key, isOn]
    );
  }
}
