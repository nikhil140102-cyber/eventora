import { redirect } from 'next/navigation';

// The Budget and quotes module has been removed. Old links go to the admin home.
export default function Page() { redirect('/admin'); }
