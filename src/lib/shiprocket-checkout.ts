import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { quoteShiprocketRates, ShiprocketError, type ShiprocketDeliveryOption, type ShiprocketDeliverySpeed, type ShiprocketParcel, type ShiprocketQuote, type ShiprocketRate } from "@/lib/shiprocket";
import { getSiteSettings, type ShopifyCheckoutAddress } from "@/lib/storefront";
import type { ShopifyCart, SiteSettings } from "@/lib/types";
import type { CashfreeCheckoutBuyer } from "@/lib/cashfree-shopify";

const parcelConfigSchema = z.object({
  // Used when the admin panel has no bag size for a product: one unit of bag space per started block of this many grams.
  gramsPerUnit: z.number().int().positive(),
  // Wrapped bundle sizes. Each holds up to maxUnits of space.
  tiers: z.array(z.object({
    maxUnits: z.number().int().min(1),
    emptyGrams: z.number().int().positive(),
    lengthCm: z.number().int().positive(),
    widthCm: z.number().int().positive(),
    heightCm: z.number().int().positive(),
  }).strict()).min(1),
}).strict().refine(({ tiers }) => new Set(tiers.map((tier) => tier.maxUnits)).size === tiers.length);

const gramsPerUnit = { GRAMS: 1, KILOGRAMS: 1000, OUNCES: 28.349523125, POUNDS: 453.59237 };

export function shiprocketCheckoutEnabled(): boolean {
  return process.env.SHIPROCKET_CHECKOUT_RATES === "1";
}

export function checkoutParcel(cart: ShopifyCart, packUnits: Record<string, number> = {}): ShiprocketParcel {
  let rawConfig: unknown;
  try { rawConfig = JSON.parse(process.env.SHIPROCKET_CHECKOUT_PARCELS || "null"); } catch { rawConfig = null; }
  const config = parcelConfigSchema.safeParse(rawConfig);
  if (!config.success) throw new ShiprocketError("Delivery rates are temporarily unavailable. Try again shortly.", 503);

  const lineQuantity = cart.lines.reduce((total, line) => total + line.quantity, 0);
  const shippable = cart.lines.filter((line) => line.merchandise.requiresShipping !== false);
  let parcelGrams = 0;
  let spaceUnits = 0;
  for (const { merchandise, quantity } of shippable) {
    const { weight, weightUnit } = merchandise;
    if (!weight || !Number.isFinite(weight) || weight < 0 || !weightUnit || !gramsPerUnit[weightUnit]) {
      throw new ShiprocketError("Delivery rates are temporarily unavailable for an item in your bag.", 503);
    }
    const grams = weight * gramsPerUnit[weightUnit];
    const unitsPerItem = Object.hasOwn(packUnits, merchandise.product.handle) ? packUnits[merchandise.product.handle]! : Math.ceil(grams / config.data.gramsPerUnit);
    spaceUnits += unitsPerItem * quantity;
    parcelGrams += grams * quantity;
  }
  const tier = [...config.data.tiers].sort((a, b) => a.maxUnits - b.maxUnits).find((bag) => bag.maxUnits >= spaceUnits);
  if (lineQuantity !== cart.totalQuantity || !spaceUnits || !tier) {
    throw new ShiprocketError("We couldn't prepare a delivery quote for this bag. Refresh checkout and try again.", 409);
  }
  parcelGrams += tier.emptyGrams;
  return { weightKg: Math.ceil(parcelGrams) / 1000, lengthCm: tier.lengthCm, widthCm: tier.widthCm, heightCm: tier.heightCm };
}

/** The courier quote plus the packed bag it was priced for, so the order can record what to ship. */
export type CheckoutShiprocketQuote = ShiprocketQuote & { parcel: ShiprocketParcel };

export async function getCheckoutShiprocketQuote(cart: ShopifyCart, pin: string): Promise<CheckoutShiprocketQuote> {
  // Published bag sizes from the admin panel; if settings can't be read, quote from weight rather than block checkout.
  const { packUnits } = await getSiteSettings().catch((): SiteSettings => ({}));
  const parcel = checkoutParcel(cart, packUnits);
  return { ...(await quoteShiprocketRates(pin, parcel)), parcel };
}

function cheapestRate(rates: ShiprocketRate[]): ShiprocketRate | null {
  return [...rates].sort((a, b) => Number(a.amount) - Number(b.amount) || a.etaHours - b.etaHours || a.courierId - b.courierId)[0] ?? null;
}

/** Only two customer-facing services: the lowest price overall and the lowest price arriving within 96 hours. */
export function shiprocketDeliveryOptions({ rates }: ShiprocketQuote): ShiprocketDeliveryOption[] {
  return [
    { speed: "standard", title: "Standard delivery", rate: cheapestRate(rates) },
    { speed: "prime", title: "Prime delivery", rate: cheapestRate(rates.filter((rate) => rate.etaHours < 96)) },
  ];
}

export function selectShiprocketRate(quote: ShiprocketQuote, speed: ShiprocketDeliverySpeed = "standard"): ShiprocketRate {
  const option = shiprocketDeliveryOptions(quote).find((item) => item.speed === speed);
  if (!option?.rate) {
    throw new ShiprocketError(speed === "prime"
      ? "Prime delivery is not available for this PIN code. Choose Standard delivery."
      : "No delivery quote is available for this order. Try again shortly.", 409);
  }
  return option.rate;
}

type QuoteDetails = {
  cart: ShopifyCart;
  address: ShopifyCheckoutAddress;
  buyer: CashfreeCheckoutBuyer;
  shipping: ShiprocketRate;
};

export function shiprocketQuoteToken(details: QuoteDetails, total: number, secret: string): string {
  const { cart, address, buyer, shipping } = details;
  const lines = cart.lines.map((line) => [line.id, line.merchandise.id, line.quantity]).sort();
  const paise = Math.round(total * 100);
  const hash = createHmac("sha256", secret)
    .update(JSON.stringify(["shiprocket-checkout-v1", cart.id, lines, address, buyer, shipping, paise]))
    .digest("base64url");
  return `${paise}.${hash}`;
}

export function readShiprocketQuoteTotal(details: QuoteDetails, token: string, secret: string): number {
  const paise = Number(token.split(".", 1)[0]);
  const message = "Your delivery quote changed. Check delivery again before paying.";
  if (!Number.isSafeInteger(paise) || paise < 100 || paise > 100_000_000) throw new ShiprocketError(message, 409);
  const received = Buffer.from(token);
  const expected = Buffer.from(shiprocketQuoteToken(details, paise / 100, secret));
  if (received.length !== expected.length || !timingSafeEqual(received, expected)) throw new ShiprocketError(message, 409);
  return paise / 100;
}
