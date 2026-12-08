import { redirect } from 'next/navigation';

// The event Budget tab has been removed. Old links go to the event's Details tab.
export default async function Page({ params }) { const { slug } = await params; redirect(`/admin/events/${slug}`); }
