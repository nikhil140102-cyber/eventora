import { NextResponse } from 'next/server';
import { db } from '@/lib/db.js';
import { getCurrentUser } from '@/lib/auth.js';
import { can } from '@/lib/permissions.js';
import { csvCell } from '@/lib/format.js';
import { audit } from '@/lib/audit.js';

export const dynamic = 'force-dynamic';

export async function GET(_req, { params }) {
  const { slug } = await params;
  const user = await getCurrentUser();
  if (!user || user.must_change_password) return NextResponse.json({ error: 'Unauthorised' }, { status: 401 });
  const event = await db.one('select id, slug from events where slug = $1 and deleted_at is null', [slug]);
  if (!event || !(await can(user.id, 'registration.export', event.id))) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const rows = await db.rows(
    `select u.full_name, u.email, u.phone, u.company, u.job_title, r.status, r.created_at
       from registrations r join users u on u.id = r.user_id where r.event_id = $1 order by r.created_at`,
    [event.id]
  );
  const head = ['Name', 'Email', 'Phone', 'Company', 'Job title', 'Status', 'Registered at'];
  const lines = [head.join(',')].concat(
    rows.map((r) => [r.full_name, r.email, r.phone, r.company, r.job_title, r.status, new Date(r.created_at).toISOString()].map(csvCell).join(','))
  );
  await audit(db, user.id, 'registration.exported', 'event', event.id, { rows: rows.length });
  return new NextResponse(lines.join('\n'), {
    headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${event.slug}-registrations.csv"` },
  });
}
