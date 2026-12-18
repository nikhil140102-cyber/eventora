import { timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import { runDueJobs } from '@/lib/bulksend.js';
import { purgeBin } from '@/lib/bin.js';

export const dynamic = 'force-dynamic';
// The longest Vercel's free plan lets a function run.
export const maxDuration = 300;

// The daily mail job (see vercel.json). Vercel calls it with "Authorization: Bearer <CRON_SECRET>" once CRON_SECRET is set in the project settings.
// It sends the messages scheduled for today (or earlier) and then whatever emails are still waiting in the queue.
// It also removes the events that have been in the Bin for more than the Bin days set on the Platform page.
// Without the right secret it does nothing, so nobody else can trigger it.
export async function GET(request) {
  const secret = String(process.env.CRON_SECRET || '');
  const given = String(request.headers.get('authorization') || '');
  const want = `Bearer ${secret}`;
  const ok = secret.length >= 16 && given.length === want.length && timingSafeEqual(Buffer.from(given), Buffer.from(want));
  if (!ok) return new NextResponse('Unauthorized', { status: 401 });
  const purged = await purgeBin();
  const r = await runDueJobs();
  return NextResponse.json({
    ok: true,
    events_removed_from_bin: purged,
    off: !!r.off,
    scheduled_messages_run: r.ran,
    results: r.results,
    sent: r.drain?.sent ?? 0,
    failed: r.drain?.failed ?? 0,
    still_waiting: r.drain?.left ?? 0,
  });
}
