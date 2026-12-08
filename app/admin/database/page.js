import { redirect } from 'next/navigation';

// The People database page has been removed. Old links go to the admin home.
export default function Page() { redirect('/admin'); }
