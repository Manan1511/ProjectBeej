import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { MAX_CART_QUANTITY } from "@/lib/commerce";
import { quoteFastestShiprocketRate, ShiprocketError, type ShiprocketParcel, type ShiprocketRate } from "@/lib/shiprocket";
import type { ShopifyCheckoutAddress } from "@/lib/storefront";
import type { ShopifyCart } from "@/lib/types";
import type { CashfreeCheckoutBuyer } from "@/lib/cashfree-shopify";

const parcelTiersSchema = z.array(z.object({
  maxItems: z.number().int().min(1).max(MAX_CART_QUANTITY),
  emptyGrams: z.number().int().positive(),
  lengthCm: z.number().int().positive(),
  widthCm: z.number().int().positive(),
  heightCm: z.number().int().positive(),
}).strict()).min(1).max(MAX_CART_QUANTITY).refine((tiers) =>
  new Set(tiers.map((tier) => tier.maxItems)).size === tiers.length && tiers.some((tier) => tier.maxItems === MAX_CART_QUANTITY)
);

const gramsPerUnit = { GRAMS: 1, KILOGRAMS: 1000, OUNCES: 28.349523125, POUNDS: 453.59237 };

export function shiprocketCheckoutEnabled(): boolean {
  return process.env.SHIPROCKET_CHECKOUT_RATES === "1";
}

export function checkoutParcel(cart: ShopifyCart): ShiprocketParcel {
  let rawTiers: unknown;
  try { rawTiers = JSON.parse(process.env.SHIPROCKET_CHECKOUT_PARCELS || "[]"); } catch { rawTiers = null; }
  const tiers = parcelTiersSchema.safeParse(rawTiers);
  if (!tiers.success) throw new ShiprocketError("Delivery rates are temporarily unavailable. Try again shortly.", 503);

  const lineQuantity = cart.lines.reduce((total, line) => total + line.quantity, 0);
  const shippable = cart.lines.filter((line) => line.merchandise.requiresShipping !== false);
  const itemCount = shippable.reduce((total, line) => total + line.quantity, 0);
  const tier = tiers.data.sort((a, b) => a.maxItems - b.maxItems).find((box) => box.maxItems >= itemCount);
  if (lineQuantity !== cart.totalQuantity || !itemCount || !tier) {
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
