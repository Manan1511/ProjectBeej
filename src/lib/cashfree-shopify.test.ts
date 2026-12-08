import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/shopify-admin-auth", () => ({
  getShopifyAdminStoreDomain: () => "shop.example.com",
  getShopifyAdminAccessToken: async () => "token",
}));

import { readCashfreeDraftQuote } from "./cashfree-shopify";

const money = { shopMoney: { amount: "299.0", currencyCode: "INR" }, presentmentMoney: { amount: "299.0", currencyCode: "INR" } };
const orderId = `beej_${"a".repeat(32)}`;
const state = { version: 1, status: "processing", orderId, environment: "sandbox", source: "bag", createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z", extraPaymentIds: [] };

afterEach(() => vi.unstubAllGlobals());

describe("readCashfreeDraftQuote", () => {
  it("exposes each draft line's Shopify variant as variantId so the paid order can be created", async () => {
    const draftOrder = {
      id: "gid://shopify/DraftOrder/1",
      totalPriceSet: money,
      state: { value: JSON.stringify(state), compareDigest: "digest" },
      lineItems: { nodes: [
        { quantity: 1, title: "Peri Peri", sku: "", taxable: true, requiresShipping: true, variant: { id: "gid://shopify/ProductVariant/9" }, originalUnitPriceSet: money, discountedTotalSet: money, taxLines: [] },
        { quantity: 1, title: "Custom", sku: null, taxable: true, requiresShipping: true, variant: null, originalUnitPriceSet: money, discountedTotalSet: money, taxLines: [] },
      ] },
    };
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ data: { draftOrder } }), { status: 200 })));

    const draft = await readCashfreeDraftQuote("gid://shopify/DraftOrder/1");
    expect(draft?.lineItems.map((line) => line.variantId)).toEqual(["gid://shopify/ProductVariant/9", null]);
    expect(draft?.lineItems[0]).not.toHaveProperty("variant");
  });
});
