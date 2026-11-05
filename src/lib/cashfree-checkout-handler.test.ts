import { describe, expect, it } from "vitest";
import {
  cashfreeShippingOptionsSchema,
  checkoutRequestIsSameOrigin,
} from "./cashfree-checkout-handler";

describe("Cashfree checkout request validation", () => {
  it("accepts the checkout form payload with names in buyer and address fields separate", () => {
    const result = cashfreeShippingOptionsSchema.safeParse({
      source: "bag",
      buyer: {
        firstName: "Cashfree",
        lastName: "Sandbox",
        email: "cashfree-sandbox@example.com",
        phone: "9999999999",
      },
      address: {
        address1: "1 Test Lane",
        address2: "",
        city: "Surat",
        province: "Gujarat",
        zip: "395007",
      },
    });

    expect(result.success).toBe(true);
  });

  it("recognizes the browser origin when Next uses its internal dev host", () => {
    const request = new Request("http://0.0.0.0:3002/api/payments/cashfree/shipping-options", {
      method: "POST",
      headers: {
        origin: "http://localhost:3002",
        host: "localhost:3002",
        "x-forwarded-host": "localhost:3002",
        "x-forwarded-proto": "http",
      },
      body: "{}",
    });

    expect(checkoutRequestIsSameOrigin(request)).toBe(true);
  });

  it("rejects a cross-origin request even when it supplies the local host", () => {
    const request = new Request("http://0.0.0.0:3002/api/payments/cashfree/shipping-options", {
      method: "POST",
      headers: {
        origin: "http://attacker.example",
        host: "localhost:3002",
        "x-forwarded-proto": "http",
      },
      body: "{}",
    });

    expect(checkoutRequestIsSameOrigin(request)).toBe(false);
  });
});
