import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ShopifyCart } from "@/lib/types";

const mocks = vi.hoisted(() => ({
  getCart: vi.fn(),
  getShopifyDeliveryOptions: vi.fn(),
  getSiteSettings: vi.fn(),
  createCashfreeOrder: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/cart-cookie", () => ({
  readStoredCartId: async () => "cart",
  readStoredBuyNowCartId: async () => "buy-now",
}));
vi.mock("@/lib/shopify-admin-auth", () => ({
  getShopifyAdminStoreDomain: () => "beej.myshopify.com",
  getShopifyAdminAccessToken: async () => "token",
}));
vi.mock("@/lib/storefront", () => ({
  getShopifyCart: mocks.getCart,
  getShopifyDeliveryOptions: mocks.getShopifyDeliveryOptions,
  getSiteSettings: mocks.getSiteSettings,
  selectShopifyDeliveryOptions: vi.fn(),
}));
vi.mock("@/lib/cashfree", () => ({ createCashfreeOrder: mocks.createCashfreeOrder, getCashfreeOrder: vi.fn() }));
vi.mock("@/lib/cashfree-session", () => ({ storeCashfreeCheckoutSession: vi.fn() }));
vi.mock("@/lib/request-ip", () => ({ requestBuyerIp: async () => undefined }));
vi.mock("@/lib/tracking-store", () => ({ consumeDurableRateLimit: async () => true }));

import { POST as getDelivery } from "./shipping-options/route";
import { POST as createOrder } from "./create-order/route";

const cart: ShopifyCart = {
  id: "gid://shopify/Cart/buy-now",
  checkoutUrl: "",
  totalQuantity: 2,
  cost: { subtotalAmount: { amount: "598", currencyCode: "INR" }, totalAmount: { amount: "598", currencyCode: "INR" } },
  lines: [{
    id: "line-1",
    quantity: 2,
    merchandise: {
      id: "gid://shopify/ProductVariant/1",
      title: "Peri Peri",
      availableForSale: true,
      weight: 100,
      weightUnit: "GRAMS",
      requiresShipping: true,
      price: { amount: "299", currencyCode: "INR" },
      selectedOptions: [],
      product: { id: "product-1", title: "Peri Peri", handle: "peri-peri", productType: "Makhana" },
    },
  }],
};
const checkout = {
  source: "buy-now",
  buyer: { firstName: "Test", lastName: "Buyer", email: "test@example.com", phone: "9876543210" },
  address: { address1: "Gateway of India", city: "Mumbai", province: "Maharashtra", zip: "400001" },
};
const attemptId = "f32329bb-6473-453e-8bc2-6d72aa79ec13";
const draftId = "gid://shopify/DraftOrder/1";
const request = (body: unknown) => new NextRequest("http://localhost:3000/checkout", {
  method: "POST", headers: { origin: "http://localhost:3000" }, body: JSON.stringify(body),
});
const money = (amount: string) => ({ presentmentMoney: { amount, currencyCode: "INR" } });

describe("Shiprocket Cashfree checkout", () => {
  const parcelQueries: Array<Record<string, string>> = [];
  const draftInputs: Array<{ shippingLine: unknown; metafields: Array<{ value: string }> }> = [];
  let rate: number;
  let primeEta: number;

  beforeEach(() => {
    parcelQueries.length = 0;
    draftInputs.length = 0;
    rate = 132.84;
    primeEta = 72;
    const environment = {
      CASHFREE_ENVIRONMENT: "sandbox",
      CASHFREE_APP_ID: "cashfree-app",
      CASHFREE_SECRET_KEY: "cashfree-secret",
      CASHFREE_SESSION_SECRET: "secret".repeat(8),
      SHOPIFY_MODE: "live",
      SHOPIFY_ADMIN_CLIENT_ID: "shopify-app",
      SHOPIFY_ADMIN_CLIENT_SECRET: "shopify-secret",
      SHOPIFY_STOREFRONT_PUBLIC_TOKEN: "storefront-token",
      SHIPROCKET_CHECKOUT_RATES: "1",
      SHIPROCKET_API_EMAIL: "shipping@example.com",
      SHIPROCKET_API_PASSWORD: "shipping-secret",
      SHIPROCKET_PICKUP_PINCODE: "395003",
      SHIPROCKET_CHECKOUT_PARCELS: JSON.stringify({
        gramsPerUnit: 120,
        tiers: [
          { maxUnits: 30, emptyGrams: 100, lengthCm: 35, widthCm: 30, heightCm: 20 },
          { maxUnits: 2, emptyGrams: 50, lengthCm: 20, widthCm: 12, heightCm: 10 },
        ],
      }),
    };
    for (const [key, value] of Object.entries(environment)) vi.stubEnv(key, value);
    mocks.getCart.mockResolvedValue(cart);
    mocks.getSiteSettings.mockResolvedValue({});
    mocks.createCashfreeOrder.mockImplementation(async ({ orderId, amount }) => ({
      order_id: orderId, order_amount: amount, order_currency: "INR", order_status: "ACTIVE",
      payment_session_id: "test-session", order_tags: { shopify_draft_id: draftId },
    }));
    vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
      if (url.endsWith("/auth/login")) return Response.json({ token: "shiprocket-token" });
      if (url.includes("/courier/serviceability/")) {
        parcelQueries.push(Object.fromEntries(new URL(url).searchParams));
        return Response.json({ status: 200, data: { available_courier_companies: [
          { courier_company_id: 10, courier_name: "Delhivery Air", rate: 151.72, etd_hours: primeEta },
          { courier_company_id: 1, courier_name: "Blue Dart Surface", rate, etd_hours: 120 },
          { courier_company_id: 3, courier_name: "Blocked", rate: 23, etd_hours: 12, blocked: 1 },
        ] } });
      }
      const { query, variables } = JSON.parse(String(init.body));
      const shippingAmount = variables.input?.shippingLine?.priceWithCurrency?.amount ?? "132.84";
      const totals = { totalPriceSet: money((598 + Number(shippingAmount)).toFixed(2)), totalShippingPriceSet: money(shippingAmount) };
      if (query.includes("draftOrderCalculate")) {
        expect(variables.input.shippingLine).toEqual(expect.objectContaining({ title: expect.stringMatching(/^(Blue Dart Surface|Delhivery Air)$/) }));
        return Response.json({ data: { draftOrderCalculate: { calculatedDraftOrder: totals, userErrors: [] } } });
      }
      if (query.includes("draftOrderCreate")) {
        draftInputs.push(variables.input);
        return Response.json({ data: { draftOrderCreate: { draftOrder: { id: draftId, ready: true, presentmentCurrencyCode: "INR", ...totals }, userErrors: [] } } });
      }
      if (query.includes("query BeejCashfreeDraft")) {
        return Response.json({ data: { draftOrder: { id: draftId, state: { value: draftInputs[0]?.metafields[0]?.value } } } });
      }
      throw new Error("Unexpected provider request");
    }));
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("offers Standard and Prime and uses the selected Standard quote for payment", async () => {
    const response = await getDelivery(request(checkout));
    expect(response.status).toBe(200);
    const quote = await response.json();
    expect(quote).toMatchObject({ deliverySpeed: "standard", carrier: { courierId: 1, amount: "132.84", etaHours: 120 }, total: { amount: "730.84", currencyCode: "INR" } });
    expect(quote.deliveryOptions).toEqual([
      { speed: "standard", title: "Standard delivery", rate: { courierId: 1, title: "Blue Dart Surface", amount: "132.84", etaHours: 120 } },
      { speed: "prime", title: "Prime delivery", rate: { courierId: 10, title: "Delhivery Air", amount: "151.72", etaHours: 72 } },
    ]);
    const payment = await createOrder(request({ ...checkout, attemptId, deliverySpeed: "standard", deliveryQuoteToken: quote.deliveryQuoteToken }));
    expect(payment.status).toBe(200);
    expect(parcelQueries).toEqual(Array(2).fill({
      pickup_postcode: "395003", delivery_postcode: "400001", weight: "0.25", cod: "0", length: "20", breadth: "12", height: "10",
    }));
    expect(mocks.getCart).toHaveBeenCalledWith("buy-now", undefined);
    expect(mocks.getShopifyDeliveryOptions).not.toHaveBeenCalled();
    expect(draftInputs[0]?.shippingLine).toEqual({ title: "Blue Dart Surface", priceWithCurrency: { amount: "132.84", currencyCode: "INR" } });
    expect(JSON.parse(draftInputs[0]!.metafields[0]!.value)).toMatchObject({
      shiprocketCourierId: 1,
      parcel: { weightKg: 0.25, lengthCm: 20, widthCm: 12, heightCm: 10 },
    });
    expect(mocks.createCashfreeOrder).toHaveBeenCalledWith(expect.objectContaining({ amount: 730.84 }), attemptId);
  });

  it("lets the customer choose Prime and ships with its cheapest under-four-day service", async () => {
    const quote = await (await getDelivery(request({ ...checkout, deliverySpeed: "prime" }))).json();
    expect(quote.deliverySpeed).toBe("prime");
    expect(quote.carrier).toEqual({ courierId: 10, title: "Delhivery Air", amount: "151.72", etaHours: 72 });
    const payment = await createOrder(request({ ...checkout, attemptId, deliverySpeed: "prime", deliveryQuoteToken: quote.deliveryQuoteToken }));
    expect(payment.status).toBe(200);
    expect(draftInputs[0]?.shippingLine).toEqual({ title: "Delhivery Air", priceWithCurrency: { amount: "151.72", currencyCode: "INR" } });
    expect(JSON.parse(draftInputs[0]!.metafields[0]!.value)).toMatchObject({ shiprocketCourierId: 10 });
  });

  it("rejects a quote token used with a different delivery speed", async () => {
    const quote = await (await getDelivery(request(checkout))).json();
    const payment = await createOrder(request({ ...checkout, attemptId, deliverySpeed: "prime", deliveryQuoteToken: quote.deliveryQuoteToken }));
    expect(payment.status).toBe(409);
    expect(draftInputs).toHaveLength(0);
  });

  it("does not offer Prime at the four-day boundary and refuses a Prime selection", async () => {
    primeEta = 96;
    const quote = await (await getDelivery(request(checkout))).json();
    expect(quote.deliveryOptions).toEqual([
      expect.objectContaining({ speed: "standard", rate: expect.any(Object) }),
      expect.objectContaining({ speed: "prime", rate: null }),
    ]);
    const response = await getDelivery(request({ ...checkout, deliverySpeed: "prime" }));
    expect(response.status).toBe(409);
  });

  it("rejects delivery speeds outside Standard and Prime", async () => {
    const response = await getDelivery(request({ ...checkout, deliverySpeed: "express" }));
    expect(response.status).toBe(400);
  });

  it("rejects a changed carrier rate before creating a draft or opening Cashfree", async () => {
    const quote = await (await getDelivery(request(checkout))).json();
    rate = 141.72;
    const payment = await createOrder(request({ ...checkout, attemptId, deliverySpeed: "standard", deliveryQuoteToken: quote.deliveryQuoteToken }));
    expect(payment.status).toBe(409);
    expect(draftInputs).toHaveLength(0);
    expect(mocks.createCashfreeOrder).not.toHaveBeenCalled();
  });

  it("rejects a quote when box measurements are missing", async () => {
    vi.stubEnv("SHIPROCKET_CHECKOUT_PARCELS", "");
    const response = await getDelivery(request(checkout));
    expect(response.status).toBe(503);
    expect(parcelQueries).toHaveLength(0);
  });

  const line = (handle: string, quantity: number, weight: number) => ({
    ...cart.lines[0]!, id: handle, quantity,
    merchandise: { ...cart.lines[0]!.merchandise, weight, product: { ...cart.lines[0]!.merchandise.product, handle } },
  });
  const quoteBag = async (lines: ShopifyCart["lines"]) => {
    mocks.getCart.mockResolvedValue({ ...cart, lines, totalQuantity: lines.reduce((total, item) => total + item.quantity, 0) });
    parcelQueries.length = 0;
    return getDelivery(request(checkout));
  };

  it("sizes the bag from what is inside it, so a pouch or a mixed bag does not use the jar bag", async () => {
    mocks.getSiteSettings.mockResolvedValue({ packUnits: { "peri-peri": 1, "classic-makhana": 3 } });
    await quoteBag([line("peri-peri", 1, 120)]);
    expect(parcelQueries[0]).toMatchObject({ weight: "0.17", length: "20", breadth: "12", height: "10" });

    await quoteBag([line("classic-makhana", 1, 230)]);
    expect(parcelQueries[0]).toMatchObject({ weight: "0.33", length: "35", breadth: "30", height: "20" });

    await quoteBag([line("peri-peri", 1, 120), line("classic-makhana", 1, 230)]);
    expect(parcelQueries[0]).toMatchObject({ weight: "0.45", length: "35", breadth: "30", height: "20" });
  });

  it("quotes a new product with no bag size by its weight, and a size set in the admin panel wins", async () => {
    await quoteBag([line("new-snack", 1, 100)]);
    expect(parcelQueries[0]).toMatchObject({ length: "20" });
    await quoteBag([line("new-snack", 1, 500)]);
    expect(parcelQueries[0]).toMatchObject({ length: "35" });
    mocks.getSiteSettings.mockResolvedValue({ packUnits: { "new-snack": 5 } });
    await quoteBag([line("new-snack", 1, 100)]);
    expect(parcelQueries[0]).toMatchObject({ length: "35" });
  });

  it("still quotes by weight when the admin settings cannot be read", async () => {
    mocks.getSiteSettings.mockRejectedValue(new Error("down"));
    const response = await quoteBag([line("new-snack", 1, 100)]);
    expect(response.status).toBe(200);
    expect(parcelQueries[0]).toMatchObject({ length: "20" });
  });
});
