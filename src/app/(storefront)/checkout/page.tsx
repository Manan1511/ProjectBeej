import type { Metadata } from "next";
import { headers } from "next/headers";
import { CashfreeCheckout } from "@/components/CashfreeCheckout";
import { cashfreeCheckoutConfigured, getCashfreeEnvironment, type CashfreeCheckoutSource } from "@/lib/cashfree-core";
import { shiprocketCheckoutEnabled } from "@/lib/shiprocket-checkout";
import { getGeoapifyKey } from "@/lib/geoapify-address";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Secure checkout",
  description: "Complete your Project Beej order.",
  robots: { index: false, follow: false },
};

function requestUsesCanonicalHttpsOrigin(requestHeaders: Headers): boolean {
  if (process.env.NODE_ENV !== "production") return false;
  const forwardedProtocol = requestHeaders.get("x-forwarded-proto")?.split(",")[0]?.trim().toLowerCase();
  const forwardedHost = requestHeaders.get("x-forwarded-host")?.split(",")[0]?.trim();
  const requestHost = requestHeaders.get("host")?.trim() || forwardedHost;
  if (forwardedProtocol !== "https" || !requestHost || !process.env.SITE_URL) return false;

  try {
    const canonical = new URL(process.env.SITE_URL);
    const requestOrigin = new URL(`https://${requestHost}`);
    return canonical.protocol === "https:"
      && canonical.pathname === "/"
      && !canonical.search
      && !canonical.hash
      && requestOrigin.origin === canonical.origin;
  } catch {
    return false;
  }
}

export default async function CheckoutPage({ searchParams }: { searchParams: Promise<{ source?: string }> }) {
  const params = await searchParams;
  const source: CashfreeCheckoutSource = params.source === "buy-now" ? "buy-now" : "bag";
  const environment = getCashfreeEnvironment();
  const canonicalProductionRequest = environment !== "production" || requestUsesCanonicalHttpsOrigin(await headers());
  const enabled = cashfreeCheckoutConfigured() && canonicalProductionRequest;
  return <main id="main-content" className="cart-page cashfree-checkout-page">
    <div className="cart-title-row"><div><p className="eyebrow">PROJECT BEEJ</p><h1>Checkout</h1></div><div className="checkout-steps"><span>1 · BAG</span><span className="step-active">2 · DETAILS</span><span>3 · DONE</span></div></div>
    <CashfreeCheckout enabled={enabled} environment={environment} productionSiteRequired={!canonicalProductionRequest} source={source} carrierRatesEnabled={shiprocketCheckoutEnabled()} addressSuggestionsEnabled={Boolean(getGeoapifyKey())} />
  </main>;
}
