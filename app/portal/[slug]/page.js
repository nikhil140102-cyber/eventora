import PortalFrame from '@/components/portal/Frame.js';
import { Overview } from '@/components/portal/views.js';
import { loadPortal } from '@/lib/portal.js';

export const dynamic = 'force-dynamic';
export const maxDuration = 60; // finding a face on an ID can take a while the first time

// The guest's event page: the Overview. The other sections are tabs under /portal/<slug>/<tab>.
export default async function PortalEvent({ params, searchParams }) {
  const { slug } = await params;
  const sp = await searchParams;
  const d = await loadPortal(slug);
  return (
    <PortalFrame d={d} tab="overview" sp={sp}>
      <Overview d={d} />
    </PortalFrame>
  );
}
