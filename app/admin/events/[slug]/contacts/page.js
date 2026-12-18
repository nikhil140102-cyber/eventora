import EventFrame, { Hid, loadAdminEvent } from '@/components/EventFrame.js';
import Act from '@/components/Act.js';
import RowEdit from '@/components/RowEdit.js';
import BulkBar from '@/components/BulkBar.js';
import * as A from '@/app/actions/admin.js';
import * as S from '@/app/actions/setup.js';
import { db } from '@/lib/db.js';

export const dynamic = 'force-dynamic';

export default async function ContactsTab({ params, searchParams }) {
  const { slug } = await params;
  const sp = await searchParams;
  const { event: e } = await loadAdminEvent(slug, 'contact.manage');
  const [contacts, groups] = await Promise.all([
    db.rows('select * from event_contacts where event_id = $1 order by position', [e.id]),
    db.rows(
      `select g.*, (select count(*)::int from registrations r where r.group_id = g.id) as guests from event_groups g where g.event_id = $1 order by g.position, g.created_at`,
      [e.id]
    ),
  ]);
  const ungrouped = (await db.one(`select count(*)::int as n from registrations where event_id = $1 and group_id is null and status in ('confirmed','attended')`, [e.id])).n;
  const groupSelect = (name, id, value) => (
    <select form={id} name={name} defaultValue={value || ''}><option value="">Everyone</option>{groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select>
  );
  // Categories already used on this event, offered as suggestions, plus a few common ones.
  const CATS = [...new Set([...contacts.map((c) => c.category).filter(Boolean), 'Registration', 'Travel and cab', 'Hotel and stay', 'Food and meals', 'Speakers', 'Sponsors', 'Emergency'])];
  const BF = 'bulk-contacts';
  return (
    <EventFrame event={e} tab="contacts" sp={sp}>
      <datalist id="contact-cats">{CATS.map((c) => <option key={c} value={c} />)}</datalist>
      <div className="card tight">
        <div className="toolbar"><b>Points of contact</b><span className="muted small">Give each person a category so everyone sees who is responsible for what. Guests see the contact for their group, the general contacts, and the escalation contact with a &quot;message us and we will respond ASAP&quot; note. A contact with the Public page switch on also shows as a card on the event&apos;s public page.</span></div>
        {contacts.length ? (
          <BulkBar formId={BF} action={A.bulkUpdateContacts} noun="contact" title="Edit many at once">
            <Hid eventId={e.id} tab="contacts" />
            <label>Looks after
              <select name="group_id" defaultValue=""><option value="">No change</option><option value="__everyone">Everyone</option>{groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select></label>
            <label>Category
              <input name="category" list="contact-cats" maxLength={60} placeholder="No change" autoComplete="off" /></label>
            <label>On the public page
              <select name="show_public" defaultValue=""><option value="">No change</option><option value="on">Show</option><option value="off">Hide</option></select></label>
            <label>Escalation contact
              <select name="is_escalation" defaultValue=""><option value="">No change</option><option value="yes">Yes</option><option value="no">No</option></select></label>
            <label className="tog"><input type="checkbox" name="clear_category" /><i /> Remove the category</label>
          </BulkBar>
        ) : null}
        <table className="tbl-pad fit-c sticky-first wide-tbl">
          <thead><tr><th>Name</th><th>Category</th><th>Role</th><th>Public page</th><th>Phone</th><th>WhatsApp</th><th>Email</th><th>Looks after</th><th>Escalation</th><th className="sticky-act">Actions</th></tr></thead>
          <tbody>
            {contacts.map((c) => {
              const fid = `c-${c.id}`;
              return (
                <tr key={c.id}>
                  <td><input type="checkbox" name="ids" value={c.id} form={BF} className="bulk-pick" aria-label={`Select ${c.name}`} style={{ marginRight: 8, verticalAlign: 'middle' }} /><input form={fid} name="name" defaultValue={c.name} style={{ fontWeight: 600, width: 'calc(100% - 26px)' }} /></td>
                  <td><input form={fid} name="category" list="contact-cats" defaultValue={c.category} placeholder="For example Registration" maxLength={60} autoComplete="off" /></td>
                  <td><input form={fid} name="role_title" defaultValue={c.role_title} /></td>
                  <td><label className="tog"><input form={fid} type="checkbox" name="show_public" defaultChecked={c.show_public} aria-label={`Show ${c.name} on the public page`} /><i /></label></td>
                  <td><input form={fid} name="phone" defaultValue={c.phone} /></td>
                  <td><input form={fid} name="whatsapp" defaultValue={c.whatsapp} placeholder="+91 98..." /></td>
                  <td><input form={fid} name="email" type="email" defaultValue={c.email} /></td>
                  <td>{groupSelect('group_id', fid, c.group_id)}</td>
                  <td><label className="tog"><input form={fid} type="checkbox" name="is_escalation" defaultChecked={c.is_escalation} /><i /></label></td>
                  <td className="sticky-act"><div className="stack">
                    <form id={fid} action={A.updateContact}><Hid eventId={e.id} tab="contacts" id={c.id} /><RowEdit /></form>
                    <form action={A.deleteContact}><Hid eventId={e.id} tab="contacts" id={c.id} /><Act k="remove" /></form>
                  </div></td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {contacts.length === 0 ? <div className="empty">No contacts yet.</div> : null}
      </div>
      <form action={A.addContact} className="card">
        <h2>Add a contact</h2>
        <Hid eventId={e.id} tab="contacts" />
        <div className="form-grid">
          <div><label htmlFor="c_name">Name</label><input id="c_name" name="name" required /></div>
          <div><label htmlFor="c_cat">Category (responsible for)</label><input id="c_cat" name="category" list="contact-cats" maxLength={60} placeholder="For example Registration" autoComplete="off" /></div>
          <div><label htmlFor="c_role">Role</label><input id="c_role" name="role_title" /></div>
          <div><label htmlFor="c_phone">Phone</label><input id="c_phone" name="phone" /></div>
          <div><label htmlFor="c_wa">WhatsApp number</label><input id="c_wa" name="whatsapp" placeholder="+91 98..." /></div>
          <div><label htmlFor="c_email">Email</label><input id="c_email" name="email" type="email" /></div>
          <div><label htmlFor="c_group">Looks after</label>
            <select id="c_group" name="group_id" defaultValue=""><option value="">Everyone</option>{groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select></div>
        </div>
        <label className="tog" style={{ marginTop: 10 }}><input type="checkbox" name="show_public" /><i /> Show this contact as a card on the public page (with its category, role, phone and email)</label>
        <label className="tog" style={{ marginTop: 10 }}><input type="checkbox" name="is_escalation" /><i /> This is the escalation contact (shown to everyone as the person to message if the first contact cannot help)</label>
        <button>Add contact</button>
      </form>

      <div className="card tight">
        <div className="toolbar"><b>Guest groups</b><span className="muted small">For a bigger event, split guests into groups and give each group its own contact. For example a team of four looks after about 25 guests each.</span></div>
        <table className="tbl-pad fit-c sticky-first wide-tbl">
          <thead><tr><th>Group</th><th>Guests</th><th className="sticky-act">Actions</th></tr></thead>
          <tbody>
            {groups.map((g) => {
              const fid = `g-${g.id}`;
              return (
                <tr key={g.id}>
                  <td><input form={fid} name="name" defaultValue={g.name} style={{ fontWeight: 600 }} /></td>
                  <td>{g.guests}</td>
                  <td className="sticky-act"><div className="stack">
                    <form id={fid} action={S.renameGroup}><Hid eventId={e.id} tab="contacts" id={g.id} /><RowEdit /></form>
                    <form action={S.deleteGroup}><Hid eventId={e.id} tab="contacts" id={g.id} /><Act k="remove" /></form>
                  </div></td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {groups.length === 0 ? <div className="empty">No groups. Everyone sees the general contacts.</div> : null}
        <div className="row" style={{ padding: '0 16px 16px', alignItems: 'flex-end' }}>
          <form action={S.addGroup} className="row" style={{ alignItems: 'flex-end' }}>
            <Hid eventId={e.id} tab="contacts" />
            <div><label htmlFor="g_name">New group</label><input id="g_name" name="name" placeholder="Team A" required /></div>
            <button className="small">Add group</button>
          </form>
          {groups.length > 0 ? (
            <form action={S.autoAssignGroups}><Hid eventId={e.id} tab="contacts" /><button className="secondary small">Split confirmed guests evenly across the groups</button></form>
          ) : null}
        </div>
        {groups.length > 0 ? <p className="muted small" style={{ padding: '0 16px 12px' }}>{ungrouped} confirmed {ungrouped === 1 ? 'guest has' : 'guests have'} no group yet. You can also set a guest&apos;s group on the Registrations tab.</p> : null}
      </div>
    </EventFrame>
  );
}
