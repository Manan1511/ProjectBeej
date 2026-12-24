import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/shopify-admin-auth", () => ({
  getShopifyAdminStoreDomain: () => "shop.example.com",
  getShopifyAdminAccessToken: async () => "token",
}));

import { createCashfreeTestOrder, parseCashfreeDraftState, readCashfreeDraftQuote, type CashfreeDraftQuote } from "./cashfree-shopify";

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

it("records the selected Shiprocket service and charge on the paid Shopify order", async () => {
  const total = { shopMoney: { amount: "431.84", currencyCode: "INR" }, presentmentMoney: { amount: "431.84", currencyCode: "INR" } };
  const shipping = { shopMoney: { amount: "132.84", currencyCode: "INR" }, presentmentMoney: { amount: "132.84", currencyCode: "INR" } };
  const zero = { shopMoney: { amount: "0", currencyCode: "INR" }, presentmentMoney: { amount: "0", currencyCode: "INR" } };
  const parcel = { weightKg: 1.015, lengthCm: 34, widthCm: 23, heightCm: 11 };
  const draft: CashfreeDraftQuote = {
    id: "gid://shopify/DraftOrder/1", name: "#D1", email: "buyer@example.com", phone: null, orderId,
    currencyCode: "INR", presentmentCurrencyCode: "INR", taxesIncluded: true,
    totalPriceSet: total, totalShippingPriceSet: shipping, totalTaxSet: zero, totalDiscountsSet: zero, appliedDiscountAmountSet: null,
    shippingAddress: {
      firstName: "Test", lastName: "Buyer", address1: "Gateway of India", address2: null,
      city: "Mumbai", province: "Maharashtra", provinceCode: "MH", countryCodeV2: "IN", zip: "400001", phone: null,
    },
    shippingLine: { title: "Blue Dart Air", discountedPriceSet: shipping, taxLines: [] },
    lineItems: [{
      quantity: 1, title: "Peri Peri", sku: null, taxable: true, requiresShipping: true,
      variantId: "gid://shopify/ProductVariant/9", originalUnitPriceSet: money, discountedTotalSet: money, taxLines: [],
    }],
    state: { value: JSON.stringify({ ...state, shiprocketCourierId: 1, parcel }), compareDigest: "digest" },
    createdAt: state.createdAt, updatedAt: state.updatedAt,
  };
  const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
    const { variables } = JSON.parse(String(init.body));
    expect(variables.order.note).toContain("; packed 34 x 23 x 11 cm, 1.015 kg");
    expect(variables.order.shippingLines).toEqual([{
      title: "Blue Dart Air", priceSet: shipping, taxLines: [], code: "1", source: "Shiprocket",
    }]);
    return Response.json({ data: { orderCreate: {
      order: { id: "gid://shopify/Order/1", name: "#1", test: true, displayFinancialStatus: "PAID", totalPriceSet: total },
      userErrors: [],
    } } });
  });
  vi.stubGlobal("fetch", fetchMock);
  await expect(createCashfreeTestOrder(draft, orderId, "123")).resolves.toMatchObject({ totalAmount: "431.84" });
  expect(fetchMock).toHaveBeenCalledOnce();
});

it("rejects a saved draft state whose packed size is not a positive measurement", () => {
  const parcel = { weightKg: 1, lengthCm: 34, widthCm: 23, heightCm: 11 };
  expect(parseCashfreeDraftState(JSON.stringify({ ...state, parcel }))).toMatchObject({ parcel });
  expect(parseCashfreeDraftState(JSON.stringify({ ...state, parcel: { ...parcel, heightCm: 0 } }))).toBeNull();
  expect(parseCashfreeDraftState(JSON.stringify({ ...state, parcel: "34x23x11" }))).toBeNull();
});
