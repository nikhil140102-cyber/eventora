import Link from 'next/link';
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
      `select g.*, (select count(*)::int from registrations r where r.group_id = g.id and r.status in ('confirmed','attended')) as guests from event_groups g where g.event_id = $1 order by g.position, g.created_at`,
      [e.id]
    ),
  ]);
  // Confirmed or attended guests with their group, for the Guests in groups panel.
  const members = await db.rows(
    `select r.id, r.group_id, u.full_name, u.email, u.company from registrations r join users u on u.id = r.user_id
      where r.event_id = $1 and r.status in ('confirmed','attended') order by lower(u.full_name), r.created_at`,
    [e.id]
  );
  const groupName = new Map(groups.map((g) => [g.id, g.name]));
  const one = (v) => String(Array.isArray(v) ? v[0] : v || '');
  const grp = one(sp.grp) === 'none' || groupName.has(one(sp.grp)) ? one(sp.grp) : '';
  const shownMembers = members.filter((m) => (grp === 'none' ? !m.group_id : grp ? m.group_id === grp : true));
  const contactsOf = (gid) => contacts.filter((c) => c.group_id === gid && !c.is_escalation);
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
        <div className="toolbar"><b>Guest groups</b><span className="muted small">For a bigger event, split guests into groups and choose the contact person for each group (press Edit on a group). A contact looks after one group, or everyone. Then decide which guests are in which group in the next card.</span></div>
        <table className="tbl-pad fit-c sticky-first wide-tbl">
          <thead><tr><th>Group</th><th>Contact person for queries</th><th>Guests</th><th className="sticky-act">Actions</th></tr></thead>
          <tbody>
            {groups.map((g) => {
              const fid = `g-${g.id}`;
              return (
                <tr key={g.id}>
                  <td><input form={fid} name="name" defaultValue={g.name} style={{ fontWeight: 600 }} /></td>
                  <td style={{ minWidth: 200 }}>
                    {contactsOf(g.id).length
                      ? contactsOf(g.id).map((c) => <div key={c.id}><b>{c.name}</b>{c.category || c.role_title ? <span className="muted small"> {[c.category, c.role_title].filter(Boolean).join(' · ')}</span> : null}</div>)
                      : <span className="muted small">None set, guests see the general contacts</span>}
                    <input form={fid} type="hidden" name="contacts_sent" value="1" />
                    {contacts.filter((c) => !c.is_escalation).map((c) => (
                      <input key={c.id} form={fid} type="checkbox" name="contact_ids" value={c.id} defaultChecked={c.group_id === g.id} data-modal-only="1" data-wide="1" data-heading="Contact person for queries from this group (a contact looks after one group, or everyone)"
                        aria-label={`Contact person: ${c.name}${c.role_title ? ` (${c.role_title})` : ''}${c.group_id && c.group_id !== g.id ? `, now with ${groupName.get(c.group_id) || 'another group'}` : !c.group_id ? ', now for everyone' : ''}`} style={{ display: 'none' }} />
                    ))}
                  </td>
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
        {groups.length > 0 ? <p className="muted small" style={{ padding: '0 16px 12px' }}>{ungrouped} confirmed {ungrouped === 1 ? 'guest has' : 'guests have'} no group yet. Put them in a group in the Guests in groups card below.</p> : null}
      </div>

      {groups.length > 0 ? (
        <div className="card tight">
          <div className="toolbar"><b>Guests in groups</b><span className="muted small">Choose which group each guest is in. Tick guests, pick a group and press the button. Each guest then sees the contact person of their group.</span></div>
          <nav className="subtabs" aria-label="Show guests of a group" style={{ padding: '6px 16px 14px' }}>
            <Link href={`/admin/events/${e.slug}/contacts`} className={`subtab${!grp ? ' act' : ''}`}>All ({members.length})</Link>
            {groups.map((g) => <Link key={g.id} href={`/admin/events/${e.slug}/contacts?grp=${g.id}`} className={`subtab${grp === g.id ? ' act' : ''}`}>{g.name} ({members.filter((m) => m.group_id === g.id).length})</Link>)}
            <Link href={`/admin/events/${e.slug}/contacts?grp=none`} className={`subtab${grp === 'none' ? ' act' : ''}`}>No group ({ungrouped})</Link>
          </nav>
          {members.length ? (
            <BulkBar formId="bulk-members" action={S.moveGuestsToGroup} noun="guest" title="Move to a group">
              <Hid eventId={e.id} tab="contacts" />
              <input type="hidden" name="grp" value={grp} />
              <label>Move to
                <select name="group_id" defaultValue=""><option value="">Choose a group</option><option value="__none">No group</option>{groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select></label>
            </BulkBar>
          ) : null}
          <div className="scroll-x"><table className="tbl-pad fit-c">
            <thead><tr><th>Guest</th><th>Company</th><th>Group</th></tr></thead>
            <tbody>
              {shownMembers.map((m) => (
                <tr key={m.id}>
                  <td><input type="checkbox" name="ids" value={m.id} form="bulk-members" className="bulk-pick" aria-label={`Select ${m.full_name}`} style={{ marginRight: 8, verticalAlign: 'middle' }} /><b>{m.full_name}</b><div className="muted small" style={{ marginLeft: 24 }}>{m.email}</div></td>
                  <td>{m.company || <span className="muted small">no company</span>}</td>
                  <td>{m.group_id ? groupName.get(m.group_id) : <span className="muted small">No group</span>}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
          {members.length === 0 ? <div className="empty">No confirmed guests yet.</div> : shownMembers.length === 0 ? <div className="empty">No guests in this view.</div> : null}
        </div>
      ) : null}
    </EventFrame>
  );
}
