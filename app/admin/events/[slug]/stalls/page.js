import EventFrame, { Hid, loadAdminEvent } from '@/components/EventFrame.js';
import Act from '@/components/Act.js';
import RowEdit from '@/components/RowEdit.js';
import { Badge, Stat } from '@/components/ui.js';
import ImportBox from '@/components/ImportBox.js';
import * as M from '@/app/actions/eventora.js';
import { db } from '@/lib/db.js';

export const dynamic = 'force-dynamic';
const STATUSES = [['available', 'Available'], ['booked', 'Booked'], ['confirmed', 'Confirmed'], ['setup_done', 'Set-up done']];
const TONE = { available: 'grey', booked: 'amber', confirmed: 'green', setup_done: 'green' };

export default async function StallsTab({ params, searchParams }) {
  const { slug } = await params;
  const sp = await searchParams;
  const { event: e } = await loadAdminEvent(slug, 'itinerary.manage');
  const stalls = await db.rows('select * from event_stalls where event_id = $1 order by position', [e.id]);
  const count = (s) => stalls.filter((x) => x.status === s).length;
  return (
    <EventFrame event={e} tab="stalls" sp={sp}>
      <div className="grid stats">
        <Stat label="Stalls" value={stalls.length} />
        <Stat label="Available" value={count('available')} />
        <Stat label="Booked" value={count('booked')} />
        <Stat label="Confirmed" value={count('confirmed')} />
        <Stat label="Set-up done" value={count('setup_done')} />
      </div>
      <div className="card tight">
        <div className="toolbar"><b>Stalls</b><span className="muted small">Every stall with its exhibitor and booking status. Move a stall from Available to Booked, Confirmed and Set-up done as it progresses.</span></div>
        <table className="tbl-pad fit-c sticky-first wide-tbl">
          <thead><tr><th>Stall</th><th>Exhibitor</th><th>Contact</th><th>Phone</th><th>Email</th><th>Size</th><th>Zone</th><th>Status</th><th>Notes</th><th className="sticky-act">Actions</th></tr></thead>
          <tbody>
            {stalls.map((s) => {
              const fid = `s-${s.id}`;
              return (
                <tr key={s.id}>
                  <td><input form={fid} name="stall_no" defaultValue={s.stall_no} style={{ fontWeight: 600, width: 90 }} /></td>
                  <td><input form={fid} name="exhibitor" defaultValue={s.exhibitor} /></td>
                  <td><input form={fid} name="contact_name" defaultValue={s.contact_name} /></td>
                  <td><input form={fid} name="phone" defaultValue={s.phone} /></td>
                  <td><input form={fid} name="email" type="email" defaultValue={s.email} /></td>
                  <td><input form={fid} name="size" defaultValue={s.size} placeholder="3 x 3 m" style={{ width: 90 }} /></td>
                  <td><input form={fid} name="zone" defaultValue={s.zone} style={{ width: 110 }} /></td>
                  <td><select form={fid} name="status" defaultValue={s.status}>{STATUSES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>{' '}<Badge tone={TONE[s.status]}>{(STATUSES.find(([k]) => k === s.status) || [, s.status])[1]}</Badge></td>
                  <td><input form={fid} name="notes" defaultValue={s.notes} /></td>
                  <td className="sticky-act"><div className="stack">
                    <form id={fid} action={M.updateStall}><Hid eventId={e.id} tab="stalls" id={s.id} /><RowEdit /></form>
                    <form action={M.deleteStall}><Hid eventId={e.id} tab="stalls" id={s.id} /><Act k="remove" /></form>
                  </div></td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {stalls.length === 0 ? <div className="empty">No stalls yet. Add the first one below.</div> : null}
      </div>
      <form action={M.addStall} className="card">
        <h2>Add a stall</h2>
        <Hid eventId={e.id} tab="stalls" />
        <div className="form-grid">
          <div><label htmlFor="s_no">Stall number</label><input id="s_no" name="stall_no" placeholder="A-12" /></div>
          <div><label htmlFor="s_ex">Exhibitor</label><input id="s_ex" name="exhibitor" /></div>
          <div><label htmlFor="s_cn">Contact person</label><input id="s_cn" name="contact_name" /></div>
          <div><label htmlFor="s_ph">Phone</label><input id="s_ph" name="phone" /></div>
          <div><label htmlFor="s_em">Email</label><input id="s_em" name="email" type="email" /></div>
          <div><label htmlFor="s_sz">Size</label><input id="s_sz" name="size" placeholder="3 x 3 m" /></div>
          <div><label htmlFor="s_zn">Zone or hall</label><input id="s_zn" name="zone" placeholder="Hall 2" /></div>
          <div><label htmlFor="s_st">Status</label><select id="s_st" name="status" defaultValue="available">{STATUSES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
          <div className="span-2"><label htmlFor="s_nt">Notes</label><input id="s_nt" name="notes" placeholder="Power point, corner stall, branding needs..." /></div>
        </div>
        <button>Add stall</button>
      </form>
      <ImportBox event={e} kind="stalls" />
    </EventFrame>
  );
}
