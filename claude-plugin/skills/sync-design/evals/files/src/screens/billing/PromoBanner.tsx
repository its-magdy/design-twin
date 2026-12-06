// src/screens/billing/PromoBanner.tsx — built from node 620:3 (Promo banner)
import { useEffect } from "react";
import { trackEvent } from "../../lib/analytics";
import { useFlag } from "../../lib/flags";

export function PromoBanner() {
  const show = useFlag("yearly-promo");
  useEffect(() => {
    if (show) trackEvent("billing_promo_viewed");
  }, [show]);
  if (!show) return null;
  return (
    <div data-dt-node="620:3" className="rounded-lg bg-amber-100 px-4 py-5">
      <p data-dt-node="620:4" className="text-sm">Get 2 months free on yearly</p>
    </div>
  );
}
