import PeopleTab from '@/components/PeopleTab.js';

export const dynamic = 'force-dynamic';
export const maxDuration = 60; // making many logins at once hashes a password for each

export default function GuestsTab(props) {
  return <PeopleTab {...props} side="guest" />;
}
