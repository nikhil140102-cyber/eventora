import { notFound, redirect } from 'next/navigation';
import PortalFrame from '@/components/portal/Frame.js';
import { AgendaTab, ContactsTab, DocumentsTab, GuestsTab, ItineraryTab, MealsTab, PassTab, PollsTab, RequestsTab, TAB_TITLES, TripTab, itineraryAction } from '@/components/portal/views.js';
import { TAB_DEFS, loadPortal } from '@/lib/portal.js';

export const dynamic = 'force-dynamic';
export const maxDuration = 60; // finding a face on an ID can take a while the first time

// One tab of the guest's event page. A tab this guest does not have (module off, nothing to show yet) goes back to the Overview.
export default async function PortalTab({ params, searchParams }) {
  const { slug, tab } = await params;
  const sp = await searchParams;
  if (!TAB_DEFS.some((t) => t.key === tab) || tab === 'overview') notFound();
  const d = await loadPortal(slug);
  if (!d.tabs.some((t) => t.key === tab)) redirect(`/portal/${slug}`);
  const [title, sub] = TAB_TITLES[tab];
  const body = {
    pass: <PassTab d={d} />,
    trip: <TripTab d={d} show={typeof sp.show === 'string' ? sp.show : ''} />,
    itinerary: <ItineraryTab d={d} />,
    agenda: <AgendaTab d={d} />,
    meals: <MealsTab d={d} />,
    documents: <DocumentsTab d={d} />,
    contacts: <ContactsTab d={d} />,
    requests: <RequestsTab d={d} />,
    guests: <GuestsTab d={d} />,
    polls: <PollsTab d={d} />,
  }[tab];
  return (
    <PortalFrame d={d} tab={tab} sp={sp} title={title} sub={sub} actions={tab === 'itinerary' ? itineraryAction(d) : null}>
      {body}
    </PortalFrame>
  );
}
