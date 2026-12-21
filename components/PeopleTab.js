import Link from 'next/link';
import EventFrame, { Hid, loadAdminEvent } from '@/components/EventFrame.js';
import { Badge } from '@/components/ui.js';
import Act from '@/components/Act.js';
import RowEdit from '@/components/RowEdit.js';
import BulkBar from '@/components/BulkBar.js';
import FilterBar from '@/components/FilterBar.js';
import { BOOKING_STATUS, STATUS_LABEL, statusLabel } from '@/lib/bookstatus.js';
import { Check } from '@/components/icons.js';
import ImportBox from '@/components/ImportBox.js';
import * as A from '@/app/actions/admin.js';
import { can } from '@/lib/permissions.js';
import { db } from '@/lib/db.js';
import ExtraInput from '@/components/ExtraInput.js';
import { extraQuestions } from '@/lib/formextra.js';
import { eventFeatures } from '@/lib/features.js';
import { guestsWithoutLogin } from '@/lib/guestlogins.js';
import { loginInfo } from '@/lib/guestaccess.js';
import PasswordInput from '@/components/PasswordInput.js';

// The last column: whether this person has an attendee login (a registration) for the event, the password when the team knows it
// (only for people who may see passwords), and, in the row's edit window, the boxes to make a login or set a password.
function LoginCell({ g, u, fid, manage, canReg, canPw }) {
  const email = String(g.email || '').trim().toLowerCase();
  let state;
  if (!email) state = <span className="muted">No email</span>;
  else if (!u) state = <span className="muted">No login yet</span>;
  else state = u.status === 'confirmed' || u.status === 'attended' ? 'Has a login' : `Registered (${u.status})`;
  const confirmed = u && (u.status === 'confirmed' || u.status === 'attended');
  const li = u && confirmed ? loginInfo(u, u.status) : null;
  const pw = canPw && li ? li.pw : null;
  const note = u && confirmed && !pw ? (u.is_team ? 'Team account' : u.must_change_password ? 'Temporary password: send it from the Email tab' : li.note) : '';
  // Making a login registers the person (registration.manage); setting a password on an existing login only needs the password permission.
  const canEdit = manage && email && !(u && u.is_team) && (!u || confirmed);
  const showBox = canEdit && !u && canReg;
  const showPw = canEdit && canPw && (u || canReg);
  return (
    <td className="pw-cell">
      <div className="small" data-login>{state}</div>
      {pw ? <code title="The password this person logs in with">{pw}</code> : note ? <div className="muted xs">{note}</div> : null}
      {showBox || showPw ? (
        <div className="pw-fields">
          {showBox ? <input form={fid} type="checkbox" name="create_login" aria-label="Create an attendee login" /> : null}
          {showPw ? <input form={fid} name="new_password" data-label="Set a password (at least 8 characters)" placeholder="Leave empty to keep it" autoComplete="off" spellCheck={false} /> : null}
        </div>
      ) : null}
    </td>
  );
}

// The Travel and Hotel columns: what the team (or the client's board) has entered for this person in the Itinerary, read live so the two never disagree.
// Without the travel permission only the status shows; with it the route or hotel and a link to the entries.
// The Travel, Hotel and Meals columns are only a tick: the details of each entry live in the Itinerary (the tick opens it for this person).
// ok = everything booked, warn = something still to arrange (or changed or delayed), bad = only cancelled entries, '' = nothing added.
function tripState(list) {
  if (!list.length) return '';
  const live = list.filter((b) => b.status !== 'cancelled');
  if (!live.length) return 'bad';
  return live.every((b) => b.status === 'booked') ? 'ok' : 'warn';
}
const statusText = (list) => list.map((b) => statusLabel(b.status)).join(', ');

function Tick({ label, state, title, href }) {
  const word = state === 'bad' ? 'cancelled' : state === 'warn' ? 'not finished' : state ? 'yes' : 'none';
  const inner = (
    <>
      {label ? <span className="tk-lab">{label}</span> : null}
      <span className={`tk ${state || 'off'}`} aria-hidden="true">{state === 'bad' ? '\u00d7' : state ? <Check /> : null}</span>
      <span className="sr-only">{label ? `${label}: ` : ''}{word}</span>
    </>
  );
  return href && state ? <Link className="tk-row" href={href} title={title}>{inner}</Link> : <span className="tk-row" title={title}>{inner}</span>;
}

// Shared by the Guests tab (side="guest") and the Hosts tab (side="host"): same table, same actions, filtered by type.
export default async function PeopleTab({ params, searchParams, side = 'guest' }) {
  const isHost = side === 'host';
  const tab = isHost ? 'hosts' : 'guests';
  const { slug } = await params;
  const sp = await searchParams;
  const { event: e, user } = await loadAdminEvent(slug, 'guest.view');
  const manage = await can(user.id, 'guest.manage', e.id);
  // Making a login also registers the person, so it needs the registration permission as well.
  const canLogin = manage && (await can(user.id, 'registration.manage', e.id));
  const everyone = await db.rows('select * from guests where event_id = $1 order by side, full_name', [e.id]);
  const guests = everyone.filter((g) => g.side === side);
  // Seeing and setting passwords is its own permission (the same one the Registrations tab uses).
  const canPw = await can(user.id, 'registration.resend_login', e.id);
  // Who already has a login for this event (a registration), by email, and who has an email but none yet.
  const regs = await db.rows(
    `select lower(u.email) as email, r.status, u.board_password_enc, u.must_change_password,
            exists (select 1 from memberships m join roles ro on ro.id = m.role_id where m.user_id = u.id and ro.key <> 'attendee') as is_team
       from registrations r join users u on u.id = r.user_id where r.event_id = $1`,
    [e.id]
  );
  const regOf = new Map(regs.map((r) => [r.email, r]));
  const missing = canLogin ? await guestsWithoutLogin(e.id, side) : [];
  // The questions this event added to its registration form become columns here and boxes in the add form.
  const extra = await extraQuestions(e.id);
  // Food preference and allergy notes belong to the Meals module: they show here only while Meals is on for the event.
  const mealsOn = (await eventFeatures(e.id)).has('meals');
  // Travel, Hotel and Meals columns: flights and stays entered for each person, and how many meals are planned for them.
  const canTravel = await can(user.id, 'travel.manage', e.id);
  const canMeals = await can(user.id, 'itinerary.manage', e.id);
  const emails = [...new Set(guests.map((g) => String(g.email || '').trim().toLowerCase()).filter(Boolean))];
  const [trips, mealCounts, mailUsers] = await Promise.all([
    db.rows(`select id, guest_id, user_id, kind, status, provider, from_place, to_place, occupancy from travel_bookings where event_id = $1 and kind in ('flight','hotel','cab') order by starts_at nulls last, created_at`, [e.id]),
    db.rows('select guest_id, count(*)::int as n from event_meals where event_id = $1 group by guest_id', [e.id]),
    emails.length ? db.rows('select id, lower(email) as email from users where lower(email) = any($1::text[])', [emails]) : [],
  ]);
  const userOf = new Map(mailUsers.map((u) => [u.email, u.id]));
  const mealsFor = new Map(mealCounts.map((m) => [m.guest_id, m.n]));
  const tripsOf = (g, kind) => {
    const uid = userOf.get(String(g.email || '').trim().toLowerCase());
    return trips.filter((b) => b.kind === kind && (b.guest_id === g.id || (!b.guest_id && uid && b.user_id === uid)));
  };
  const nameQ = (g) => encodeURIComponent(g.full_name);
  const count = (f) => guests.filter(f).length;
  // Filters above the table (in the page address): the flight, the mode of travel, and a search. They only change which rows are listed.
  const one = (v) => String(Array.isArray(v) ? v[0] : v || '').trim();
  const flightF = ['has', 'none', ...BOOKING_STATUS].includes(one(sp.flight)) ? one(sp.flight) : '';
  const modeF = ['flight', 'cab', 'both', 'none'].includes(one(sp.mode)) ? one(sp.mode) : '';
  const qF = one(sp.q).toLowerCase().slice(0, 80);
  const hasFlight = (g) => tripsOf(g, 'flight').length > 0;
  const hasCab = (g) => !!g.needs_cab || tripsOf(g, 'cab').length > 0;
  // The Cab tick: from the cab entries in the Itinerary; a person marked as needing a cab with no entry yet gets an amber tick (still to arrange).
  const cabState = (g) => { const l = tripsOf(g, 'cab'); return l.length ? tripState(l) : g.needs_cab ? 'warn' : ''; };
  const cabTitle = (g) => { const l = tripsOf(g, 'cab'); return l.length ? `Cab: ${statusText(l)}` : g.needs_cab ? 'Needs a cab, none added in the Itinerary yet' : 'No cab'; };
  const filtered = !!(flightF || modeF || qF);
  const shown = guests.filter((g) => {
    if (flightF === 'has' && !hasFlight(g)) return false;
    if (flightF === 'none' && hasFlight(g)) return false;
    if (BOOKING_STATUS.includes(flightF) && !tripsOf(g, 'flight').some((b) => b.status === flightF)) return false;
    if (modeF === 'flight' && !hasFlight(g)) return false;
    if (modeF === 'cab' && !hasCab(g)) return false;
    if (modeF === 'both' && !(hasFlight(g) && hasCab(g))) return false;
    if (modeF === 'none' && (hasFlight(g) || hasCab(g))) return false;
    if (qF && ![g.full_name, g.email, g.company, g.phone].some((x) => String(x || '').toLowerCase().includes(qF))) return false;
    return true;
  });
  const stats = isHost ? [
    ['Hosts', guests.length],
    ['Arrived', count((g) => g.status === 'attended')],
    ['Not attended', count((g) => g.status === 'not_attended')],
    ['Using a cab', count((g) => g.needs_cab)],
    ['Companies', new Set(guests.map((g) => g.company.trim().toLowerCase()).filter(Boolean)).size],
  ] : [
    ['Attended', count((g) => g.status === 'attended')],
    ['Not attended', count((g) => g.status === 'not_attended')],
    ['Using a cab', count((g) => g.needs_cab)],
    ['Companies', new Set(guests.map((g) => g.company.trim().toLowerCase()).filter(Boolean)).size],
    ['Hosts arrived', everyone.filter((g) => g.side === 'host' && g.status === 'attended').length],
    ['Guests arrived', count((g) => g.status === 'attended')],
  ];
  const STATUS = [['invited', 'Invited'], ['confirmed', 'Confirmed'], ['attended', 'Attended'], ['not_attended', 'Not attended']];
  return (
    <EventFrame event={e} tab={tab} sp={sp}>
      <div className="statrow">{stats.map(([l, n]) => <div key={l} className="mini"><b>{n}</b><span>{l}</span></div>)}</div>
      <div className="card tight">
        <div className="toolbar"><b>{isHost ? 'Host list' : 'Guest list'}</b><span className="muted small">{isHost ? `${guests.length} ${guests.length === 1 ? 'host' : 'hosts'} from your side.` : `${guests.length} invited guests. Registered attendees are added to the attendee guest list automatically.`}</span><a className="btn small secondary" style={{ marginTop: 0, marginLeft: 'auto' }} href={`/admin/events/${e.slug}/passes?side=${side}`}>Check-in passes (QR)</a>{isHost ? null : <a className="btn small" style={{ marginTop: 0 }} href={`/admin/events/${e.slug}/boards`}>Guest boards (login)</a>}</div>
        <FilterBar
          idp="pf" active={filtered} clearHref={`/admin/events/${e.slug}/${tab}`}
          fields={[
            { kind: 'select', name: 'flight', label: 'Flight', value: flightF, options: [{ value: '', label: 'Any' }, { value: 'has', label: 'Has a flight' }, { value: 'none', label: 'No flight added' }, ...BOOKING_STATUS.map((v) => ({ value: v, label: STATUS_LABEL[v] }))] },
            { kind: 'select', name: 'mode', label: 'Mode of travel', value: modeF, options: [{ value: '', label: 'Any' }, { value: 'flight', label: 'Flight' }, { value: 'cab', label: 'Cab' }, { value: 'both', label: 'Flight and cab' }, { value: 'none', label: 'Nothing arranged' }] },
            { kind: 'text', name: 'q', label: 'Search', value: one(sp.q).slice(0, 80), placeholder: 'Name, email, company or phone' },
          ]}
          count={filtered ? `${shown.length} of ${guests.length}` : `${guests.length} ${guests.length === 1 ? (isHost ? 'host' : 'guest') : (isHost ? 'hosts' : 'guests')}`}
          note="Flight uses the flights added in the Itinerary. A cab counts when the person needs one or has a cab entry."
        />
        {manage && guests.length ? (
          <BulkBar formId={`bulk-${tab}`} action={A.bulkUpdateGuests} noun={isHost ? 'host' : 'guest'} nounMany={isHost ? 'hosts' : 'guests'} title="Edit many at once">
            <Hid eventId={e.id} tab={tab} />
            <label>Status
              <select name="status" defaultValue=""><option value="">No change</option>{STATUS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
            <label>Company<input name="company" placeholder="No change" maxLength={120} /></label>
            <label>Designation<input name="designation" placeholder="No change" maxLength={80} /></label>
            <label>Invited by<input name="invited_by" placeholder="No change" maxLength={80} /></label>
            <label>Cab
              <select name="needs_cab" defaultValue=""><option value="">No change</option><option value="yes">Needs a cab</option><option value="no">No cab needed</option></select></label>
            {mealsOn ? (
              <label>Food
                <select name="diet" defaultValue=""><option value="">No change</option><option value="veg">Veg</option><option value="nonveg">Non-veg</option><option value="clear">Not told</option></select></label>
            ) : null}
            <label>Type
              <select name="side" defaultValue=""><option value="">No change</option><option value="guest">Guest</option><option value="host">Host</option></select></label>
          </BulkBar>
        ) : null}
        <div className="tk-legend" aria-label="What the ticks mean"><span>Travel, Hotel and Meals come from the Itinerary. Press a tick to open it.</span><span className="tk-row"><span className="tk ok"><Check /></span> all booked</span><span className="tk-row"><span className="tk warn"><Check /></span> still to arrange</span><span className="tk-row"><span className="tk bad">{'\u00d7'}</span> cancelled</span></div>
        <div className="scroll-x"><table className={`tbl-pad guest-tbl sticky-first wide-tbl${extra.length ? ' has-extra' : ''}`}>
          <thead><tr><th>Name</th><th>Email</th><th>Phone</th><th>Company</th><th>Designation</th><th>Invited by</th><th>Travel</th><th>Hotel</th><th>Meals</th>{mealsOn ? <><th>Food</th><th>Allergies or notes</th></> : null}{extra.map((f) => <th key={f.field_key}>{f.label}</th>)}<th>Status</th><th>Password</th><th className="sticky-act">Actions</th></tr></thead>
          <tbody>
            {shown.map((g) => {
              const fid = `g-${g.id}`;
              return (
                <tr key={g.id}>
                  <td>{manage ? <input type="checkbox" name="ids" value={g.id} form={`bulk-${tab}`} className="bulk-pick" aria-label={`Select ${g.full_name}`} style={{ marginRight: 8, verticalAlign: 'middle' }} /> : null}<input form={fid} type="hidden" name="side" value={g.side} /><input form={fid} type="hidden" name="absence_reason" value={g.absence_reason || ''} /><input form={fid} name="full_name" defaultValue={g.full_name} style={{ fontWeight: 600, width: manage ? 'calc(100% - 26px)' : undefined }} disabled={!manage} /></td>
                  <td><input form={fid} name="email" type="email" defaultValue={g.email} placeholder="no email" disabled={!manage} /></td>
                  <td><input form={fid} name="phone" defaultValue={g.phone || ''} placeholder="no phone" disabled={!manage} /></td>
                  <td><input form={fid} name="company" defaultValue={g.company} disabled={!manage} /></td>
                  <td><input form={fid} name="designation" defaultValue={g.designation} disabled={!manage} /></td>
                  <td><input form={fid} name="invited_by" defaultValue={g.invited_by} disabled={!manage} /></td>
                  <td className="tk-cell">
                    <div className="tk-stack">
                      <Tick label="Flight" state={tripState(tripsOf(g, 'flight'))} title={tripsOf(g, 'flight').length ? `Flight: ${statusText(tripsOf(g, 'flight'))}` : 'No flight in the Itinerary'} href={canTravel ? `/admin/events/${e.slug}/travel?view=flight&q=${nameQ(g)}` : ''} />
                      <Tick label="Cab" state={cabState(g)} title={cabTitle(g)} href={canTravel ? `/admin/events/${e.slug}/travel?view=cab&q=${nameQ(g)}` : ''} />
                    </div>
                    {manage ? <input form={fid} name="needs_cab" type="checkbox" defaultChecked={g.needs_cab} data-modal-only="1" data-label="Needs a cab" style={{ display: 'none' }} /> : null}
                  </td>
                  <td className="tk-cell"><Tick state={tripState(tripsOf(g, 'hotel'))} title={tripsOf(g, 'hotel').length ? `Hotel: ${statusText(tripsOf(g, 'hotel'))}` : 'No hotel stay in the Itinerary'} href={canTravel ? `/admin/events/${e.slug}/travel?view=hotel&q=${nameQ(g)}` : ''} /><span className="sr-only"> Hotel</span></td>
                  <td className="tk-cell">
                    {(() => {
                      const mine = mealsFor.get(g.id) || 0;
                      const total = (mealsFor.get(null) || 0) + mine;
                      return <Tick state={total ? 'ok' : ''} title={total ? `${total} ${total === 1 ? 'meal' : 'meals'}${mine ? `, ${mine} just for ${isHost ? 'this host' : 'this guest'}` : ''}` : 'No meals in the Itinerary'} href={canMeals ? `/admin/events/${e.slug}/meals?q=${nameQ(g)}` : ''} />;
                    })()}
                    <span className="sr-only"> Meals</span>
                  </td>
                  {mealsOn ? (
                    <>
                      <td><select form={fid} name="diet" defaultValue={g.diet || ''} disabled={!manage} aria-label="Food preference"><option value="">Not told</option><option value="veg">Veg</option><option value="nonveg">Non-veg</option></select></td>
                      <td style={{ minWidth: 180 }}><input form={fid} name="food_notes" defaultValue={g.food_notes || ''} placeholder="none" disabled={!manage} /></td>
                    </>
                  ) : null}
                  {extra.map((f) => <td key={f.field_key}><ExtraInput f={f} form={fid} value={g.answers?.[f.field_key]?.value || ''} disabled={!manage} /></td>)}
                  <td><select form={fid} name="status" defaultValue={g.status} disabled={!manage}>{STATUS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></td>
                  <LoginCell g={g} u={regOf.get(String(g.email || '').trim().toLowerCase())} fid={fid} manage={manage} canReg={canLogin} canPw={canPw} />
                  <td className="sticky-act">{manage ? (
                    <div className="stack">
                      {manage ? <form id={fid} action={A.updateGuest}><Hid eventId={e.id} tab={tab} id={g.id} /><RowEdit /></form> : null}
                      {manage ? <form action={A.deleteGuest}><Hid eventId={e.id} tab={tab} id={g.id} /><Act k="remove" /></form> : null}
                    </div>) : null}</td>
                </tr>
              );
            })}
          </tbody>
        </table></div>
        {guests.length === 0 ? <div className="empty">{isHost ? 'No hosts yet.' : 'No guests yet.'}</div> : shown.length === 0 ? <div className="empty">No {isHost ? 'hosts' : 'guests'} match these filters. Change them or press Clear filters.</div> : null}
      </div>
      {canLogin && missing.length > 0 ? (
        <form action={A.createGuestLogins} className="card tight">
          <Hid eventId={e.id} tab={tab} />
          <input type="hidden" name="side" value={side} />
          <div className="toolbar"><b>{missing.length} {missing.length === 1 ? (isHost ? 'host has' : 'guest has') : (isHost ? 'hosts have' : 'guests have')} an email but no login</b><span className="muted small">A login gives them an attendee dashboard and puts them on the Email tab's Registered people list. Nothing is emailed.</span><button className="small" style={{ marginTop: 0, marginLeft: 'auto' }}>Create logins ({missing.length})</button></div>
        </form>
      ) : null}
      {manage ? (
        <form action={A.addGuest} className="card">
          <h2>{isHost ? 'Add a host' : 'Add a guest'}</h2>
          <Hid eventId={e.id} tab={tab} />
          <div className="form-grid">
            <div><label htmlFor="g_name">Name</label><input id="g_name" name="full_name" required /></div>
            <div><label htmlFor="g_email">Email</label><input id="g_email" name="email" type="email" /></div>
            <div><label htmlFor="g_phone">Phone</label><input id="g_phone" name="phone" /></div>
            <div><label htmlFor="g_company">Company</label><input id="g_company" name="company" /></div>
            <div><label htmlFor="g_desig">Designation</label><input id="g_desig" name="designation" /></div>
            <div><label htmlFor="g_by">Invited by</label><input id="g_by" name="invited_by" /></div>
            <div><label htmlFor="g_side">Type</label><select id="g_side" name="side" defaultValue={side}><option value="guest">Guest</option><option value="host">Host</option></select></div>
            <div><label htmlFor="g_status">Status</label><select id="g_status" name="status" defaultValue="invited">{STATUS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
            {mealsOn ? (
              <>
                <div><label htmlFor="g_diet">Food</label><select id="g_diet" name="diet" defaultValue=""><option value="">Not told</option><option value="veg">Veg</option><option value="nonveg">Non-veg</option></select></div>
                <div className="span-2"><label htmlFor="g_food">Allergies or food notes</label><input id="g_food" name="food_notes" placeholder="For example nut allergy" /></div>
              </>
            ) : null}
            <div><label className="tog"><input type="checkbox" name="needs_cab" /><i /> Needs a cab</label></div>
            {extra.map((f) => <div key={f.field_key}><label htmlFor={`g_x_${f.field_key}`}>{f.label}</label><ExtraInput f={f} id={`g_x_${f.field_key}`} /></div>)}
            {canLogin ? (
              <div className="span-2">
                <label className="tog"><input type="checkbox" name="create_login" defaultChecked /><i /> Create an attendee login</label>
                {canPw ? (
                  <div style={{ marginTop: 10 }}>
                    <label htmlFor="g_pw">Password for their login</label>
                    <PasswordInput id="g_pw" placeholder="Optional. Empty makes a temporary one" />
                  </div>
                ) : null}
                <div className="muted small" style={{ marginTop: 6 }}>With an email, {isHost ? 'the host' : 'the guest'} gets an attendee account and a confirmed registration for this event, so they have a dashboard and the Email tab can reach them. {canPw ? 'A password you type (or make with Random) is used as it is and shown in the Password column. Left empty, they get a temporary one that you send from the Email tab. ' : ''}Nothing is emailed now.</div>
              </div>
            ) : null}
          </div>
          <button>{isHost ? 'Add host' : 'Add guest'}</button>
        </form>
      ) : null}
      {manage ? <ImportBox event={e} kind={isHost ? 'hosts' : 'guests'} /> : null}
    </EventFrame>
  );
}
