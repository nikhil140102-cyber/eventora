import { NextResponse } from 'next/server';
import { db } from '@/lib/db.js';
import { getCurrentUser } from '@/lib/auth.js';
import { can } from '@/lib/permissions.js';
import { templateCsv } from '@/lib/csv.js';
import { IMPORTS } from '@/lib/importers.js';

export const dynamic = 'force-dynamic';

// The sample sheet for an import: the column names and two example rows. /import-template?kind=registrations
export async function GET(req, { params }) {
  const { slug } = await params;
  const kind = new URL(req.url).searchParams.get('kind') || '';
  const spec = IMPORTS[kind];
  const user = await getCurrentUser();
  if (!user || user.must_change_password) return NextResponse.json({ error: 'Unauthorised' }, { status: 401 });
  const event = await db.one('select id, slug from events where slug = $1 and deleted_at is null', [slug]);
  if (!event || !spec || !(await can(user.id, spec.perm, event.id))) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  return new NextResponse(templateCsv(spec.columns, spec.example), {
    headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${event.slug}-${kind}-template.csv"`, 'Cache-Control': 'no-store' },
  });
}
