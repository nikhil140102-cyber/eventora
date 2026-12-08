import EventFrame, { Hid, loadAdminEvent } from '@/components/EventFrame.js';
import Act from '@/components/Act.js';
import RowEdit from '@/components/RowEdit.js';
import ImportBox from '@/components/ImportBox.js';
import * as A from '@/app/actions/admin.js';
import { can } from '@/lib/permissions.js';
import { db } from '@/lib/db.js';
import ExtraInput from '@/components/ExtraInput.js';
import { extraQuestions } from '@/lib/formextra.js';
import { eventFeatures } from '@/lib/features.js';

// Shared by the Guests tab (side="guest") and the Hosts tab (side="host"): same table, same actions, filtered by type.
export default async function PeopleTab({ params, searchParams, side = 'guest' }) {
  const isHost = side === 'host';
  const tab = isHost ? 'hosts' : 'guests';
  const { slug } = await params;
  const sp = await searchParams;
  const { event: e, user } = await loadAdminEvent(slug, 'guest.view');
  const manage = await can(user.id, 'guest.manage', e.id);
  const everyone = await db.rows('select * from guests where event_id = $1 order by side, full_name', [e.id]);
  const guests = everyone.filter((g) => g.side === side);
  // The questions this event added to its registration form become columns here and boxes in the add form.
  const extra = await extraQuestions(e.id);
  // Food preference and allergy notes belong to the Meals module: they show here only while Meals is on for the event.
  const mealsOn = (await eventFeatures(e.id)).has('meals');
  const count = (f) => guests.filter(f).length;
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
        <div className="scroll-x"><table className={`tbl-pad guest-tbl sticky-first wide-tbl${extra.length ? ' has-extra' : ''}`}>
          <thead><tr><th>Name</th><th>Email</th><th>Phone</th><th>Company</th><th>Designation</th><th>Invited by</th><th>Cab</th>{mealsOn ? <><th>Food</th><th>Allergies or notes</th></> : null}{extra.map((f) => <th key={f.field_key}>{f.label}</th>)}<th>Status</th><th className="sticky-act">Actions</th></tr></thead>
          <tbody>
            {guests.map((g) => {
              const fid = `g-${g.id}`;
              return (
                <tr key={g.id}>
                  <td><input form={fid} type="hidden" name="side" value={g.side} /><input form={fid} type="hidden" name="absence_reason" value={g.absence_reason || ''} /><input form={fid} name="full_name" defaultValue={g.full_name} style={{ fontWeight: 600 }} disabled={!manage} /></td>
                  <td><input form={fid} name="email" type="email" defaultValue={g.email} placeholder="no email" disabled={!manage} /></td>
                  <td><input form={fid} name="phone" defaultValue={g.phone || ''} placeholder="no phone" disabled={!manage} /></td>
                  <td><input form={fid} name="company" defaultValue={g.company} disabled={!manage} /></td>
                  <td><input form={fid} name="designation" defaultValue={g.designation} disabled={!manage} /></td>
                  <td><input form={fid} name="invited_by" defaultValue={g.invited_by} disabled={!manage} /></td>
                  <td><input form={fid} name="needs_cab" type="checkbox" defaultChecked={g.needs_cab} disabled={!manage} aria-label="Needs a cab" /></td>
                  {mealsOn ? (
                    <>
                      <td><select form={fid} name="diet" defaultValue={g.diet || ''} disabled={!manage} aria-label="Food preference"><option value="">Not told</option><option value="veg">Veg</option><option value="nonveg">Non-veg</option></select></td>
                      <td style={{ minWidth: 180 }}><input form={fid} name="food_notes" defaultValue={g.food_notes || ''} placeholder="none" disabled={!manage} /></td>
                    </>
                  ) : null}
                  {extra.map((f) => <td key={f.field_key}><ExtraInput f={f} form={fid} value={g.answers?.[f.field_key]?.value || ''} disabled={!manage} /></td>)}
                  <td><select form={fid} name="status" defaultValue={g.status} disabled={!manage}>{STATUS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></td>
                  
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
        {guests.length === 0 ? <div className="empty">{isHost ? 'No hosts yet.' : 'No guests yet.'}</div> : null}
      </div>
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
          </div>
          <button>{isHost ? 'Add host' : 'Add guest'}</button>
        </form>
      ) : null}
      {manage ? <ImportBox event={e} kind={isHost ? 'hosts' : 'guests'} /> : null}
    </EventFrame>
  );
}
