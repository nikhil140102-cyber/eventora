import { Fragment } from 'react';
import EventFrame, { Hid, loadAdminEvent } from '@/components/EventFrame.js';
import Act from '@/components/Act.js';
import RowEdit from '@/components/RowEdit.js';
import * as S from '@/app/actions/setup.js';
import { db } from '@/lib/db.js';
import { appUrl } from '@/lib/mail.js';
import { FEATURES, KINDS, eventFeatures, presetFor } from '@/lib/features.js';
import { getCurrentUser } from '@/lib/auth.js';
import { can } from '@/lib/permissions.js';
import { FeatureIcon } from '@/components/icons.js';

export const dynamic = 'force-dynamic';

export default async function SetupTab({ params, searchParams }) {
  const { slug } = await params;
  const sp = await searchParams;
  const { event: e } = await loadAdminEvent(slug, 'event.setup');
  const on = await eventFeatures(e.id);
  const me = await getCurrentUser();
  const [links, extras, guests] = await Promise.all([
    db.rows('select * from event_landing_links where event_id = $1 order by position', [e.id]),
    db.rows('select x.*, u.full_name from event_extras x left join users u on u.id = x.user_id where x.event_id = $1 order by x.position', [e.id]),
    db.rows(`select u.id, u.full_name, u.email from registrations r join users u on u.id = r.user_id where r.event_id = $1 and r.status in ('confirmed','attended') order by u.full_name limit 300`, [e.id]),
  ]);
  const endpoint = `${appUrl()}/api/events/${e.slug}/register`;
  const rec = new Set(presetFor(e.kind));
  const kindLabel = (KINDS.find((k) => k.key === e.kind) || KINDS[0]).label;

  return (
    <EventFrame event={e} tab="setup" sp={sp}>
      <form action={S.saveSetup} className="card">
        <h2>What this event needs</h2>
        <p className="muted small">Switch on only what this event uses. Guests see only those sections. An evening event can be as light as a landing page and feedback, while a one- or two-day MICE or off-site event usually also needs travel, documents and support.</p>
        <Hid eventId={e.id} tab="setup" />
        <input type="hidden" name="kind" value={e.kind} />
        <input type="hidden" name="kind_other" value={e.kind_other || ''} />
        <div className="fgrid one">
          <label className="fcard">
            <input type="checkbox" name="approval_required" defaultChecked={e.approval_required} />
            <span className="fc-ico"><FeatureIcon name="approval" /></span>
            <span className="fc-txt"><b>Approve registrations first</b><small>Guests see &quot;pending&quot; until you accept them.</small></span>
            <i className="fc-sw" aria-hidden="true" />
          </label>
        </div>
        <h2 style={{ marginTop: 22 }}>Modules for this event</h2>
        <p className="muted small" style={{ margin: '0 0 4px' }}>Modules tagged Recommended are the usual set for a {kindLabel.toLowerCase()}. Switch a module off and its tab disappears from this event (and from the guest portal). Your data is kept if you switch it on again. Details, Setup, Plan, Registrations, Guests, Hosts and Email are always there.</p>
        <div className="fgrid">
          {FEATURES.filter((f) => !f.hidden).map((f, i, all) => (
            <Fragment key={f.key}>
              {i === 0 || all[i - 1].group !== f.group ? <h4 className="fgroup">{f.group}</h4> : null}
              <label className={`fcard${rec.has(f.key) ? ' rec' : ''}`}>
                <input type="checkbox" name={`f_${f.key}`} defaultChecked={on.has(f.key)} />
                <span className="fc-ico"><FeatureIcon name={f.key} /></span>
                <span className="fc-txt"><b>{f.label}{rec.has(f.key) ? <em className="rec-tag">Recommended</em> : null}{f.soon ? <em className="soon-tag">Coming soon</em> : null}</b><small>{f.note}</small></span>
                <i className="fc-sw" aria-hidden="true" />
              </label>
            </Fragment>
          ))}
        </div>
        <div className="form-actions">
          <label className="tog"><input type="checkbox" name="apply_preset" /><i /> Replace these selections with the usual set for this type of event</label>
          <button>Save setup</button>
        </div>
      </form>

      {on.has('landing') ? <><div className="card tight">
        <div className="toolbar"><b>Landing pages</b><span className="muted small">The pages where guests register for this event. More than one is fine (for example your own site and the client&apos;s page).</span></div>
        <table className="tbl-pad sticky-first wide-tbl">
          <thead><tr><th>Address</th><th>Label</th><th>Source</th><th className="sticky-act">Actions</th></tr></thead>
          <tbody>
            {links.map((l) => {
              const fid = `l-${l.id}`;
              return (
                <tr key={l.id}>
                  <td style={{ minWidth: 260 }}><input form={fid} name="url" type="url" defaultValue={l.url} /></td>
                  <td><input form={fid} name="label" defaultValue={l.label} /></td>
                  <td><input form={fid} name="source" defaultValue={l.source} placeholder="Website, HubSpot, client..." /></td>
                  <td className="sticky-act"><div className="stack">
                    <form id={fid} action={S.updateLandingLink}><Hid eventId={e.id} tab="setup" id={l.id} /><RowEdit /></form>
                    <form action={S.deleteLandingLink}><Hid eventId={e.id} tab="setup" id={l.id} /><Act k="remove" /></form>
                  </div></td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {links.length === 0 ? <div className="empty">No landing pages yet.</div> : null}
        <form action={S.addLandingLink} style={{ padding: '0 16px 16px' }}>
          <Hid eventId={e.id} tab="setup" />
          <div className="form-grid">
            <div><label htmlFor="l_url">Address</label><input id="l_url" name="url" type="url" required placeholder="https://example.com/events/..." /></div>
            <div><label htmlFor="l_label">Label</label><input id="l_label" name="label" /></div>
            <div><label htmlFor="l_source">Source</label><input id="l_source" name="source" /></div>
          </div>
          <button className="small">Add landing page</button>
        </form>
      </div>

      <div className="card folded">
        <h2>Connect a landing page</h2>
        <p className="muted small">Until the WordPress form is connected you can import a sheet on the Registrations tab. To connect it, have the form (or a HubSpot workflow) send each registration here. The person is created in the app, and the accept email with a calendar invite goes out (straight away, or when you approve).</p>
        <p><code>POST {endpoint}</code></p>
        {e.sync_key ? (
          <>
            <details><summary style={{ cursor: 'pointer' }}>Show the sync key</summary><p><code style={{ wordBreak: 'break-all' }}>{e.sync_key}</code></p>
              <pre className="mail">{`curl -X POST ${endpoint} \\
  -H "Authorization: Bearer ${e.sync_key}" \\
  -H "Content-Type: application/json" \\
  -d '{"full_name":"Asha Rao","email":"asha@example.com","phone":"98100 00000","company":"Acme"}'`}</pre></details>
            <div className="row" style={{ marginTop: 10 }}>
              <form action={S.regenerateSyncKey}><Hid eventId={e.id} tab="setup" /><button className="secondary small" style={{ marginTop: 0 }} data-confirm="The old key stops working straight away. Update the landing page with the new key or sign-ups will fail." data-confirm-label="Make a new key" data-confirm-title="Make a new sync key?">Make a new key</button></form>
              <form action={S.regenerateSyncKey}><Hid eventId={e.id} tab="setup" extra={{ clear: '1' }} /><button className="danger small" style={{ marginTop: 0 }} data-confirm="The landing page can no longer send sign-ups to this event until you create a new key.">Remove the key</button></form>
            </div>
          </>
        ) : (
          <form action={S.regenerateSyncKey}><Hid eventId={e.id} tab="setup" /><button className="small">Create a sync key</button></form>
        )}
        <p className="muted small" style={{ marginTop: 10 }}>Keep the key private: anyone with it can add registrations to this event. A Super Admin can switch this off for the whole platform.</p>
      </div></> : null}

      <div className="card tight folded">
        <div className="toolbar"><b>Others</b><span className="muted small">Extras that do not fit a standard section, for example driver or pickup details. Leave the guest empty to show it to everyone.</span></div>
        <table className="tbl-pad sticky-first wide-tbl">
          <thead><tr><th>Title</th><th>Details</th><th>For</th><th className="sticky-act">Actions</th></tr></thead>
          <tbody>
            {extras.map((x) => {
              const fid = `x-${x.id}`;
              return (
                <tr key={x.id}>
                  <td><input form={fid} name="title" defaultValue={x.title} style={{ fontWeight: 600 }} /></td>
                  <td style={{ minWidth: 280 }}><input form={fid} name="details" defaultValue={x.details} /></td>
                  <td className="muted small">{x.user_id ? x.full_name || 'One guest' : 'Everyone'}</td>
                  <td className="sticky-act"><div className="stack">
                    <form id={fid} action={S.updateExtra}><Hid eventId={e.id} tab="setup" id={x.id} /><RowEdit /></form>
                    <form action={S.deleteExtra}><Hid eventId={e.id} tab="setup" id={x.id} /><Act k="remove" /></form>
                  </div></td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {extras.length === 0 ? <div className="empty">Nothing here yet.</div> : null}
        <form action={S.addExtra} style={{ padding: '0 16px 16px' }}>
          <Hid eventId={e.id} tab="setup" />
          <div className="form-grid">
            <div><label htmlFor="x_title">Title</label><input id="x_title" name="title" required placeholder="Driver details" /></div>
            <div><label htmlFor="x_details">Details</label><input id="x_details" name="details" placeholder="Ravi, +91 98xxx xxxxx, white Innova" /></div>
            <div><label htmlFor="x_user">For</label>
              <select id="x_user" name="user_id" defaultValue=""><option value="">Everyone</option>{guests.map((g) => <option key={g.id} value={g.id}>{g.full_name || g.email}</option>)}</select></div>
          </div>
          <button className="small">Add</button>
        </form>
      </div>
    </EventFrame>
  );
}
