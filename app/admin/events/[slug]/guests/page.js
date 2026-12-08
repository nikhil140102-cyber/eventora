import PeopleTab from '@/components/PeopleTab.js';

export const dynamic = 'force-dynamic';

export default function GuestsTab(props) {
  return <PeopleTab {...props} side="guest" />;
}
