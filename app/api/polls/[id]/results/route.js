import { NextResponse } from 'next/server';
import { db } from '@/lib/db.js';
import { getCurrentUser } from '@/lib/auth.js';
import { can } from '@/lib/permissions.js';
import { isUuid } from '@/lib/format.js';

export const dynamic = 'force-dynamic';

// Live poll numbers. Only people who hold poll.vote or poll.control for the poll's event can read them.
export async function GET(_req, { params }) {
  const { id } = await params;
  const user = await getCurrentUser();
  if (!user || user.must_change_password) return NextResponse.json({ error: 'Unauthorised' }, { status: 401 });
  if (!isUuid(id)) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const poll = await db.one('select id, event_id, status from polls where id = $1', [id]);
  if (!poll) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const allowed = (await can(user.id, 'poll.vote', poll.event_id)) || (await can(user.id, 'poll.control', poll.event_id));
  if (!allowed || poll.status === 'draft') return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const options = await db.rows('select option_id as id, label, votes from v_poll_results where poll_id = $1 order by position', [id]);
  return NextResponse.json({ status: poll.status, options }, { headers: { 'Cache-Control': 'no-store' } });
}
