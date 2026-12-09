import Link from 'next/link';
import Dash from '@/components/Dash.js';
import { Alert, Badge, PageHead } from '@/components/ui.js';
import { createClient } from '@/app/actions/clients.js';
import { guardPlatform } from '@/lib/guard.js';
import { listClients } from '@/lib/clients.js';

export const dynamic = 'force-dynamic';

// The Super Admin's list of clients. Each client has its own admins, team and events and sees nothing of any other client.
export default async function ClientsPage({ searchParams }) {
  const sp = await searchParams;
  await guardPlatform();
  const clients = await listClients();
  const active = clients.filter((c) => c.status === 'active');
  const archived = clients.filter((c) => c.status === 'archived');
  const table = (rows) => (
    <table className="tbl-pad sticky-first wide-tbl">
      <thead><tr><th>Client</th><th>Contact</th><th>Admins</th><th>Team</th><th>Events</th><th>Status</th><th /></tr></thead>
      <tbody>{rows.map((c) => (
        <tr key={c.id}>
          <td><Link href={`/admin/clients/${c.id}`}><b>{c.name}</b></Link>{c.is_default ? <> <Badge tone="grey">Default</Badge></> : null}</td>
          <td className="muted small">{c.contact_name || '–'}{c.contact_email ? <div>{c.contact_email}</div> : null}</td>
          <td>{c.admins}</td><td>{c.members}</td><td>{c.events}</td>
          <td><Badge tone={c.status === 'active' ? 'green' : 'grey'}>{c.status}</Badge></td>
          <td><Link className="btn small secondary" href={`/admin/clients/${c.id}`}>Open</Link></td>
        </tr>
      ))}</tbody>
    </table>
  );
  return (
    <Dash active="clients">
      <PageHead title="Clients" sub="Each client is a separate customer. Its admins run its events and see only its own data. You, as Super Admin, see every client." />
      <Alert error={sp.error} notice={sp.notice} />

      <details className="card" open={active.length === 0}>
        <summary style={{ cursor: 'pointer', fontWeight: 700 }}>+ Add a client</summary>
        <form action={createClient} style={{ marginTop: 12 }}>
          <p className="muted small">Create the client first, then assign its admin on the next screen. The admin can add the rest of the team (registration desk, photographer, intern) and they only ever see this client.</p>
          <div className="form-grid">
            <div><label htmlFor="c_name">Client name</label><input id="c_name" name="name" required maxLength={120} placeholder="e.g. Northwind Labs" /></div>
            <div><label htmlFor="c_contact">Contact person (optional)</label><input id="c_contact" name="contact_name" maxLength={120} /></div>
            <div><label htmlFor="c_email">Contact email (optional)</label><input id="c_email" name="contact_email" type="email" /></div>
            <div><label htmlFor="c_notes">Notes (optional)</label><input id="c_notes" name="notes" maxLength={2000} /></div>
          </div>
          <button>Create client</button>
        </form>
      </details>

      <div className="card tight">
        <div className="toolbar"><b>Active clients ({active.length})</b></div>
        {table(active)}
        {active.length === 0 ? <div className="empty">No clients yet.</div> : null}
      </div>
      {archived.length ? <div className="card tight"><div className="toolbar"><b>Archived ({archived.length})</b><span className="muted small">Hidden from their admins. Nothing is deleted.</span></div>{table(archived)}</div> : null}
    </Dash>
  );
}
