import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { mockGetFreshShopifyCheckoutUrl, mockSynchronizeCartTrackingAttributes, mockStoreBuyNowCartId } = vi.hoisted(() => ({
  mockGetFreshShopifyCheckoutUrl: vi.fn(async () => "https://projectbeej-jrjrzzux.myshopify.com/cart/c/mock"),
  mockSynchronizeCartTrackingAttributes: vi.fn(async () => null),
  mockStoreBuyNowCartId: vi.fn(async () => undefined),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/request-ip", () => ({ requestBuyerIp: vi.fn(async () => "127.0.0.1") }));
vi.mock("@/lib/cart-cookie", () => ({ storeBuyNowCartId: mockStoreBuyNowCartId }));
vi.mock("@/lib/checkout-context", () => ({ synchronizeCartTrackingAttributes: mockSynchronizeCartTrackingAttributes }));
vi.mock("@/lib/storefront", () => ({
  getStorefrontMode: () => "live",
  createShopifyCart: vi.fn(async () => ({
    cartCreate: {
      cart: {
        id: "gid://shopify/Cart/buy-now-1?key=secret",
        totalQuantity: 1,
        checkoutUrl: "https://projectbeej-jrjrzzux.myshopify.com/cart/c/mock",
        lines: [
          {
            id: "gid://shopify/CartLine/1",
            quantity: 1,
            merchandise: { id: "gid://shopify/ProductVariant/1", title: "100g", product: { title: "Pudina" } },
            cost: { totalAmount: { amount: "249.00", currencyCode: "INR" } },
          },
        ],
        cost: { subtotalAmount: { amount: "249.00", currencyCode: "INR" } },
      },
      userErrors: [],
      warnings: [],
    },
  })),
  getFreshShopifyCheckoutUrl: mockGetFreshShopifyCheckoutUrl,
}));

import { POST as buyNow } from "./route";

function buyNowRequest() {
  return new NextRequest("https://projectbeej.com/api/buy-now", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ variantId: "gid://shopify/ProductVariant/1", quantity: 1 }),
  });
}

describe("POST /api/buy-now", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.clearAllMocks();
  });

  it("routes to /checkout when CASHFREE_ENVIRONMENT=production even if credentials are incomplete", async () => {
    vi.stubEnv("CASHFREE_ENVIRONMENT", "production");
    vi.stubEnv("CASHFREE_APP_ID", "");
    vi.stubEnv("CASHFREE_SECRET_KEY", "");
    vi.stubEnv("CASHFREE_SESSION_SECRET", "");

    const response = await buyNow(buyNowRequest());
    const data = (await response.json()) as { checkoutPath?: string; checkoutUrl?: string };

    expect(response.status).toBe(200);
    expect(data.checkoutPath).toBe("/checkout?source=buy-now");
    expect(data.checkoutUrl).toBeUndefined();
    expect(mockGetFreshShopifyCheckoutUrl).not.toHaveBeenCalled();
    expect(mockStoreBuyNowCartId).not.toHaveBeenCalled();
  });

  it("falls back to Shopify checkoutUrl in sandbox mode when Cashfree is unconfigured", async () => {
    vi.stubEnv("CASHFREE_ENVIRONMENT", "sandbox");
    vi.stubEnv("SHOPIFY_STORE_DOMAIN", "projectbeej-jrjrzzux.myshopify.com");
    vi.stubEnv("CASHFREE_APP_ID", "");
    vi.stubEnv("CASHFREE_SECRET_KEY", "");
    vi.stubEnv("CASHFREE_SESSION_SECRET", "");

    const response = await buyNow(buyNowRequest());
    const data = (await response.json()) as { checkoutPath?: string; checkoutUrl?: string };

    expect(response.status).toBe(200);
    expect(data.checkoutPath).toBeUndefined();
    expect(data.checkoutUrl).toBe("https://projectbeej-jrjrzzux.myshopify.com/cart/c/mock");
    expect(mockGetFreshShopifyCheckoutUrl).toHaveBeenCalledTimes(1);
  });
});
