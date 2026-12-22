import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { MAX_CART_QUANTITY } from "@/lib/commerce";
import { quoteFastestShiprocketRate, ShiprocketError, type ShiprocketParcel, type ShiprocketRate } from "@/lib/shiprocket";
import type { ShopifyCheckoutAddress } from "@/lib/storefront";
import type { ShopifyCart } from "@/lib/types";
import type { CashfreeCheckoutBuyer } from "@/lib/cashfree-shopify";

const parcelConfigSchema = z.object({
  // Space each unit of a product takes in the bag, keyed by product handle. A bubble-wrapped jar is 1.
  units: z.record(z.string().min(1), z.number().int().min(1)),
  // Bag sizes, smallest first is not required. Each bag holds up to maxUnits of space.
  tiers: z.array(z.object({
    maxUnits: z.number().int().min(1),
    emptyGrams: z.number().int().positive(),
    lengthCm: z.number().int().positive(),
    widthCm: z.number().int().positive(),
    heightCm: z.number().int().positive(),
  }).strict()).min(1),
}).strict().refine(({ units, tiers }) =>
  new Set(tiers.map((tier) => tier.maxUnits)).size === tiers.length
  && Math.max(...tiers.map((tier) => tier.maxUnits)) >= MAX_CART_QUANTITY * Math.max(1, ...Object.values(units))
);

const gramsPerUnit = { GRAMS: 1, KILOGRAMS: 1000, OUNCES: 28.349523125, POUNDS: 453.59237 };

export function shiprocketCheckoutEnabled(): boolean {
  return process.env.SHIPROCKET_CHECKOUT_RATES === "1";
}

export function checkoutParcel(cart: ShopifyCart): ShiprocketParcel {
  let rawConfig: unknown;
  try { rawConfig = JSON.parse(process.env.SHIPROCKET_CHECKOUT_PARCELS || "null"); } catch { rawConfig = null; }
  const config = parcelConfigSchema.safeParse(rawConfig);
  if (!config.success) throw new ShiprocketError("Delivery rates are temporarily unavailable. Try again shortly.", 503);

  const lineQuantity = cart.lines.reduce((total, line) => total + line.quantity, 0);
  const shippable = cart.lines.filter((line) => line.merchandise.requiresShipping !== false);
  let spaceUnits = 0;
  for (const { merchandise, quantity } of shippable) {
    const units = Object.hasOwn(config.data.units, merchandise.product.handle) ? config.data.units[merchandise.product.handle] : 0;
    if (!units) throw new ShiprocketError("Delivery rates are temporarily unavailable for an item in your bag.", 503);
    spaceUnits += units * quantity;
  }
  const tier = [...config.data.tiers].sort((a, b) => a.maxUnits - b.maxUnits).find((bag) => bag.maxUnits >= spaceUnits);
  if (lineQuantity !== cart.totalQuantity || !spaceUnits || !tier) {
    throw new ShiprocketError("We couldn't prepare a delivery quote for this bag. Refresh checkout and try again.", 409);
  }

  let parcelGrams = tier.emptyGrams;
  for (const { merchandise, quantity } of shippable) {
    const { weight, weightUnit } = merchandise;
    if (!weight || !Number.isFinite(weight) || weight < 0 || !weightUnit || !gramsPerUnit[weightUnit]) {
      throw new ShiprocketError("Delivery rates are temporarily unavailable for an item in your bag.", 503);
    }
    parcelGrams += weight * gramsPerUnit[weightUnit] * quantity;
  }
  return { weightKg: Math.ceil(parcelGrams) / 1000, lengthCm: tier.lengthCm, widthCm: tier.widthCm, heightCm: tier.heightCm };
}

export function getCheckoutShiprocketRate(cart: ShopifyCart, pin: string) {
  return quoteFastestShiprocketRate(pin, checkoutParcel(cart));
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
