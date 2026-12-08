import PlanBoard from '@/components/PlanBoard.js';

export const dynamic = 'force-dynamic';

export default function PlanPage(props) {
  return <PlanBoard {...props} mode="plan" />;
}
