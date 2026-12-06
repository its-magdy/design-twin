// src/screens/billing/PlanCard.tsx — built from node 620:5 (Plan card)
type PlanCardProps = { planName: string; trialDaysLeft: number; onUpgrade: () => void };

export function PlanCard({ planName, trialDaysLeft, onUpgrade }: PlanCardProps) {
  return (
    <section data-dt-node="620:5" className="flex flex-col gap-3 rounded-xl bg-white p-4">
      <p data-dt-node="620:6" className="text-base font-medium">{planName}</p>
      <p data-dt-node="620:7" className="text-xs text-gray-500">Your trial ends in {trialDaysLeft} days</p>
      <UpgradeButton onClick={onUpgrade} />
    </section>
  );
}

function UpgradeButton({ onClick }: { onClick: () => void }) {
  return (
    <button data-dt-node="620:8" type="button" onClick={onClick} className="h-11 w-full rounded-lg bg-brand-primary text-white">
      <span data-dt-node="620:9">Upgrade</span>
    </button>
  );
}
