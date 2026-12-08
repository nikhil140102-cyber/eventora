import Link from 'next/link';
import EventFrame, { loadAdminEvent } from '@/components/EventFrame.js';
import { db } from '@/lib/db.js';
import { passCode } from '@/lib/qrpass.js';
import { qrSvg } from '@/lib/qr.js';
import PrintButton from '@/components/PrintButton.js';

export const dynamic = 'force-dynamic';

// Printable check-in passes for the guest list and hosts. Each QR code is read at the registration desk.
export default async function PassesTab({ params, searchParams }) {
  const { slug } = await params;
  const sp = await searchParams;
  const { event: e } = await loadAdminEvent(slug, 'guest.view');
  const side = ['guest', 'host'].includes(sp.side) ? sp.side : '';
  const rows = await db.rows(`select id, full_name, company, designation, side from guests where event_id = $1 ${side ? 'and side = $2' : ''} order by side, full_name`, side ? [e.id, side] : [e.id]);
  const href = (s) => `/admin/events/${e.slug}/passes${s ? `?side=${s}` : ''}`;
  return (
    <EventFrame event={e} tab="guests" sp={sp}>
      <div className="card tight no-print">
        <div className="toolbar"><b>Check-in passes</b><span className="muted small">Print these or share them. Guests with an account also see their own pass in their portal. The registration desk scans the QR code to mark someone arrived.</span>
          <span className="row" style={{ gap: 8, marginLeft: 'auto' }}>
            <Link className={`chip-link${side === '' ? ' act' : ''}`} href={href('')}>Everyone</Link>
            <Link className={`chip-link${side === 'guest' ? ' act' : ''}`} href={href('guest')}>Guests</Link>
            <Link className={`chip-link${side === 'host' ? ' act' : ''}`} href={href('host')}>Hosts</Link>
            <PrintButton />
          </span>
        </div>
      </div>
      {rows.length === 0 ? <div className="card"><div className="empty">No one on the list yet.</div></div> : (
        <div className="pass-grid">
          {rows.map((g) => (
            <div key={g.id} className="pass">
              <div dangerouslySetInnerHTML={{ __html: qrSvg(passCode(g.id), { size: 190 }) }} />
              <div className="pn">{g.full_name}</div>
              <div className="pe">{[g.company, g.designation].filter(Boolean).join(' · ')}</div>
              <div className="pe">{g.side === 'host' ? 'Host' : 'Guest'} · {e.title}</div>
            </div>
          ))}
        </div>
      )}
    </EventFrame>
  );
}
