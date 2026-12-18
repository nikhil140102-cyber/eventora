'use server';

import { requireUser } from '@/lib/auth.js';
import { markSeen } from '@/lib/reminders.js';

// Called by the bell and the pop-up. `keys` come from the page; only reminders this person really has are marked.
export async function markRemindersSeen(keys) {
  const user = await requireUser();
  const list = Array.isArray(keys) ? keys.slice(0, 300).map((k) => String(k).slice(0, 120)) : [];
  return { ok: true, marked: await markSeen(user.id, list) };
}
