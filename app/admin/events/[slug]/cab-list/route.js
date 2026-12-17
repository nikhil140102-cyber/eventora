import { NextResponse } from 'next/server';
import { db } from '@/lib/db.js';
import { getCurrentUser } from '@/lib/auth.js';
import { can } from '@/lib/permissions.js';
import { csvCell } from '@/lib/format.js';

export const dynamic = 'force-dynamic';

// The list sent to the cab vendor: everyone who needs a cab, with phone and pickup and drop addresses.
export async function GET(_req, { params }) {
  const { slug } = await params;
  const user = await getCurrentUser();
  if (!user || user.must_change_password) return NextResponse.json({ error: 'Unauthorised' }, { status: 401 });
  const event = await db.one('select id, slug from events where slug = $1 and deleted_at is null', [slug]);
  if (!event || !((await can(user.id, 'guest.view', event.id)) || (await can(user.id, 'travel.manage', event.id)))) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  const rows = await db.rows(`select full_name, phone, pickup_address, drop_address, cab_remarks from guests where event_id = $1 and needs_cab order by full_name`, [event.id]);
  const lines = [['No.', 'Name', 'Contact number', 'Pick-up address', 'Drop address', 'Remarks'].join(',')].concat(
    rows.map((r, i) => [i + 1, r.full_name, r.phone, r.pickup_address, r.drop_address, r.cab_remarks].map(csvCell).join(','))
  );
  return new NextResponse(lines.join('\n'), {
    headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${event.slug}-cab-list.csv"` },
  });
}
