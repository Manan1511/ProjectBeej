import { NextRequest, NextResponse } from "next/server";
import { readStoredBuyNowCartId, readStoredCartId } from "@/lib/cart-cookie";
import { cashfreeCheckoutConfigured, getCashfreeConfig } from "@/lib/cashfree-core";
import { cashfreeShippingOptionsSchema, checkoutPublicError, checkoutRequestIsSameOrigin, checkoutValidationErrors, readBoundedCheckoutJson, resolveCashfreeRequestOrigin } from "@/lib/cashfree-checkout-handler";
import { getShopifyCart, getShopifyDeliveryOptions, selectShopifyDeliveryOptions, type ShopifyCheckoutAddress } from "@/lib/storefront";
import { allowIpRequest } from "@/lib/ip-rate-limit";
import { requestBuyerIp } from "@/lib/request-ip";
import { calculateCashfreeShiprocketTotal } from "@/lib/cashfree-shopify";
import { getCheckoutShiprocketQuote, selectShiprocketRate, shiprocketCheckoutEnabled, shiprocketDeliveryOptions, shiprocketQuoteToken } from "@/lib/shiprocket-checkout";

export const dynamic = "force-dynamic";

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store, max-age=0" } });
}

export async function POST(request: NextRequest) {
  if (!checkoutRequestIsSameOrigin(request)) return json({ error: "Invalid checkout origin." }, 403);
  const config = getCashfreeConfig();
  if (!cashfreeCheckoutConfigured() || !config) return json({ error: "Checkout is temporarily unavailable." }, 503);
  if (!resolveCashfreeRequestOrigin(request, config.environment)) return json({ error: config.environment === "production" ? "Live checkout is only available from the secure Project Beej website." : "Invalid checkout origin." }, 403);
  if (!await allowIpRequest("shipping-options", 30)) return json({ error: "Too many delivery quotes. Wait a minute, then try again." }, 429);
  try {
    const body = await readBoundedCheckoutJson(request);
    if (!body.ok) return json({ error: body.status === 413 ? "Checkout details are too large." : "Enter valid checkout details." }, body.status);
    const parsed = cashfreeShippingOptionsSchema.safeParse(body.value);
    if (!parsed.success) return json(checkoutValidationErrors(parsed.error.issues), 400);
    const { source, buyer, address, deliverySelections, deliverySpeed } = parsed.data;
    const cartId = source === "buy-now" ? await readStoredBuyNowCartId() : await readStoredCartId();
    if (!cartId) return json({ error: "Your bag is empty. Add your snacks again to continue." }, 409);

    const buyerIp = await requestBuyerIp();
    const shopifyAddress: ShopifyCheckoutAddress = {
      ...address,
      firstName: buyer.firstName,
      lastName: buyer.lastName,
      phone: `+91${buyer.phone}`,
      countryCode: "IN",
    };
    const cart = await getShopifyCart(cartId, buyerIp);
    if (!cart || cart.totalQuantity < 1) return json({ error: "Your bag expired. Add your snacks again to continue." }, 410);

    if (shiprocketCheckoutEnabled()) {
      const quote = await getCheckoutShiprocketQuote(cart, shopifyAddress.zip);
      const selectedSpeed = deliverySpeed ?? "standard";
      const shipping = selectShiprocketRate(quote, selectedSpeed);
      const details = { cart, address: shopifyAddress, buyer };
      const total = await calculateCashfreeShiprocketTotal(details, shipping);
      return json({
        deliveryOptions: shiprocketDeliveryOptions(quote),
        deliverySpeed: selectedSpeed,
        carrier: shipping,
        total: { amount: total.toFixed(2), currencyCode: "INR" },
        deliveryQuoteToken: shiprocketQuoteToken({ ...details, shipping }, total, config.sessionSecret),
      });
    }

    const available = await getShopifyDeliveryOptions(cartId, shopifyAddress, buyerIp);
    const quote = deliverySelections
      ? await selectShopifyDeliveryOptions(cartId, deliverySelections, buyerIp)
      : available;
    return json({
      groups: available.groups,
      ...(deliverySelections ? {
        subtotal: quote.subtotal,
        total: quote.total,
        totalQuantity: quote.totalQuantity,
      } : { subtotal: available.subtotal, totalQuantity: available.totalQuantity }),
    });
  } catch (error) {
    const result = checkoutPublicError(error);
    return json({ error: result.message }, result.status);
  }
}
