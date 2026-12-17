import { redirect } from 'next/navigation';
import { loadAdminEvent } from '@/components/EventFrame.js';
import { url } from '@/lib/guard.js';

export const dynamic = 'force-dynamic';

// The Public page is no longer a tab of its own: its editor is on the Details tab, under Details and Agenda.
// This address still works (old bookmarks): it opens the Details tab with the public page editor switched on.
export default async function PublicPageMoved({ params, searchParams }) {
  const { slug } = await params;
  const sp = await searchParams;
  await loadAdminEvent(slug, 'event.setup');
  redirect(`${url(`/admin/events/${slug}`, { open: 'public', notice: sp.notice, error: sp.error })}#public-page`);
}
