import type { Metadata } from "next";
import { CartPanel } from "@/components/CartPanel";
import { cashfreeCheckoutConfigured, getCashfreeEnvironment } from "@/lib/cashfree-core";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Your bag", description: "Review your Project Beej snacks before secure checkout.", robots: { index: false, follow: false } };

export default function CartPage() {
  const cashfreeCheckoutEnabled = cashfreeCheckoutConfigured();
  const cashfreeCheckoutUnavailable = getCashfreeEnvironment() === "production" && !cashfreeCheckoutEnabled;
  return <main id="main-content" className="cart-page artifact-cart-page"><div className="cart-title-row"><h1>Your bag</h1><div className="checkout-steps"><span className="step-active">1 · BAG</span><span>2 · DETAILS</span><span>3 · DONE</span></div></div><CartPanel cashfreeCheckoutEnabled={cashfreeCheckoutEnabled} cashfreeCheckoutUnavailable={cashfreeCheckoutUnavailable} /></main>;
}
