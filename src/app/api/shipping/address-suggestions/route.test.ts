import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ bag: vi.fn(), buyNow: vi.fn(), rateLimit: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/cart-cookie", () => ({ readStoredCartId: mocks.bag, readStoredBuyNowCartId: mocks.buyNow }));
vi.mock("@/lib/request-ip", () => ({ requestBuyerIp: async () => "192.0.2.10" }));
vi.mock("@/lib/tracking-store", () => ({ consumeDurableRateLimit: mocks.rateLimit }));

import { POST } from "./route";

const origin = "https://projectbeej.com";
const post = (body: unknown, requestOrigin = origin) => POST(new NextRequest(`${origin}/api/shipping/address-suggestions`, {
  method: "POST", headers: { origin: requestOrigin }, body: JSON.stringify(body),
}));
const query = { query: "  Gateway of India  ", source: "buy-now" };

describe("checkout address suggestions", () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    vi.stubEnv("GEOAPIFY_API_KEY", "private-key");
    vi.stubGlobal("fetch", fetchMock);
    mocks.bag.mockResolvedValue("bag");
    mocks.buyNow.mockResolvedValue("buy-now");
    mocks.rateLimit.mockResolvedValue(true);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.resetAllMocks();
  });

  it("queries Geoapify for Indian addresses and returns only editable address fields", async () => {
    const match = {
      country_code: "in", formatted: "Gateway of India, Colaba, Mumbai 400001",
      address_line1: "Gateway of India", city: "Mumbai", state: "Maharashtra",
      postcode: "400001", lat: 18.92, lon: 72.83,
    };
    fetchMock.mockResolvedValue(Response.json({ results: [
      match,
      match,
      { ...match, country_code: "gb" },
      { ...match, formatted: "Dhordo, Gujarat", address_line1: "Dhordo", city: undefined, village: "Dhordo", state: "Gujarat", postcode: "invalid" },
    ] }));

    const response = await post(query);
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toContain("no-store");
    expect(await response.json()).toEqual({ suggestions: [
      { label: match.formatted, address1: "Gateway of India", city: "Mumbai", province: "Maharashtra", zip: "400001" },
      { label: "Dhordo, Gujarat", address1: "Dhordo", city: "Dhordo", province: "Gujarat" },
    ] });
    expect(mocks.buyNow).toHaveBeenCalledOnce();
    expect(mocks.bag).not.toHaveBeenCalled();
    const url = new URL(String(fetchMock.mock.calls[0]?.[0]));
    expect(url.origin + url.pathname).toBe("https://api.geoapify.com/v1/geocode/autocomplete");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      text: "Gateway of India", filter: "countrycode:in", format: "json", limit: "5", apiKey: "private-key",
    });
    expect(mocks.rateLimit).toHaveBeenCalledWith(expect.stringMatching(/^[a-f0-9]{64}$/), { limit: 30, windowSeconds: 60 });
  });

  it("rejects invalid origins, short queries and requests without an active cart cookie", async () => {
    expect((await post(query, "https://other.example")).status).toBe(403);
    expect((await post({ ...query, query: "abc" })).status).toBe(400);
    mocks.buyNow.mockResolvedValue(null);
    expect((await post(query)).status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("lets checkout fall back to manual entry when the key, quota or service is unavailable", async () => {
    vi.stubEnv("GEOAPIFY_API_KEY", "");
    expect((await post(query)).status).toBe(503);
    vi.stubEnv("GEOAPIFY_API_KEY", "private-key");
    mocks.rateLimit.mockResolvedValueOnce(false);
    expect((await post(query)).status).toBe(429);
    expect(fetchMock).not.toHaveBeenCalled();

    fetchMock.mockResolvedValueOnce(Response.json({ error: "private-key" }, { status: 429 }));
    const response = await post(query);
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ suggestions: [] });
  });
});
