import PlanBoard from '@/components/PlanBoard.js';

export const dynamic = 'force-dynamic';

export default function ChecklistPage(props) {
  return <PlanBoard {...props} mode="checklist" />;
}
