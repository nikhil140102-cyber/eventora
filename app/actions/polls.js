'use server';

import { redirect } from 'next/navigation';
import { db } from '@/lib/db.js';
import { guard, str } from '@/lib/guard.js';
import { isUuid } from '@/lib/format.js';
import { audit } from '@/lib/audit.js';

// Open, close or reset a poll. Used by admins and anyone who has been given poll control for that event.
export async function setPollStatus(formData) {
  const pollId = str(formData, 'poll_id');
  const status = str(formData, 'status');
  const returnTo = str(formData, 'return_to');
  if (!isUuid(pollId) || !['draft', 'open', 'closed'].includes(status)) redirect('/forbidden');

  const poll = await db.one('select id, event_id from polls where id = $1', [pollId]);
  if (!poll) redirect('/forbidden');
  const user = await guard('poll.control', poll.event_id);

  await db.query('update polls set status = $2 where id = $1', [pollId, status]);
  await audit(db, user.id, `poll.${status}`, 'poll', pollId);

  const safe = returnTo.startsWith('/') && !returnTo.startsWith('//') ? returnTo : '/staff';
  redirect(safe);
}
