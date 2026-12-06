// src/screens/Billing.tsx — built from node 620:1 (Billing)
import { useSubscription } from "../lib/subscription";
import { PlanCard } from "./billing/PlanCard";
import { PromoBanner } from "./billing/PromoBanner";

export function BillingScreen() {
  const { plan, trialDaysLeft, startUpgrade } = useSubscription();
  return (
    <main data-dt-node="620:1" className="flex flex-col gap-4 px-4 py-6">
      <h1 data-dt-node="620:2" className="text-2xl font-semibold">Billing</h1>
      <PromoBanner />
      <PlanCard planName={plan.name} trialDaysLeft={trialDaysLeft} onUpgrade={startUpgrade} />
    </main>
  );
}
