import PeopleTab from '@/components/PeopleTab.js';

export const dynamic = 'force-dynamic';

export default function HostsTab(props) {
  return <PeopleTab {...props} side="host" />;
}
