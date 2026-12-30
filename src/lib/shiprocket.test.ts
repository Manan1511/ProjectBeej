import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const couriers = (...days: Array<number | string>) => ({
  status: 200,
  data: { available_courier_companies: days.map((estimated_delivery_days) => ({ city: "DELHI", state: "DELHI", estimated_delivery_days })) },
});

async function load() {
  vi.resetModules();
  return import("./shiprocket");
}

describe("shiprocket PIN serviceability", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
    vi.stubEnv("SHIPROCKET_API_EMAIL", "api@example.com");
    vi.stubEnv("SHIPROCKET_API_PASSWORD", "pa#ss");
    vi.stubEnv("SHIPROCKET_PICKUP_PINCODE", "395003");
    vi.stubEnv("SHIPROCKET_DEFAULT_WEIGHT_KG", "0.25   # typical pack weight");
  });
  afterEach(() => {
    fetchMock.mockReset();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("is unconfigured without credentials or a valid pickup PIN", async () => {
    vi.stubEnv("SHIPROCKET_PICKUP_PINCODE", "12");
    const { getShiprocketConfig, checkPincodeServiceability } = await load();
    expect(getShiprocketConfig()).toBeNull();
    await expect(checkPincodeServiceability("110001")).rejects.toMatchObject({ status: 503 });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("logs in once, looks up the route and returns the fastest courier with a tidy place name", async () => {
    fetchMock.mockResolvedValueOnce(reply({ token: "tok" })).mockResolvedValueOnce(reply(couriers(5, "3", 4)));
    const { checkPincodeServiceability } = await load();
    await expect(checkPincodeServiceability("110001")).resolves.toEqual({ serviceable: true, city: "Delhi", state: "Delhi", etaDays: 3 });

    const [loginUrl, loginInit] = fetchMock.mock.calls[0]!;
    expect(loginUrl).toBe("https://apiv2.shiprocket.in/v1/external/auth/login");
    expect(JSON.parse(loginInit.body)).toEqual({ email: "api@example.com", password: "pa#ss" });
    const [lookupUrl, lookupInit] = fetchMock.mock.calls[1]!;
    const query = new URL(lookupUrl).searchParams;
    expect(Object.fromEntries(query)).toEqual({ pickup_postcode: "395003", delivery_postcode: "110001", weight: "0.25", cod: "0" });
    expect(lookupInit.headers.Authorization).toBe("Bearer tok");
  });

  it("tidies lower-case place names", async () => {
    fetchMock.mockResolvedValueOnce(reply({ token: "tok" })).mockResolvedValueOnce(reply({ status: 200, data: { available_courier_companies: [{ city: "surat", state: "gujarat", estimated_delivery_days: 2 }] } }));
    const { checkPincodeServiceability } = await load();
    await expect(checkPincodeServiceability("395007")).resolves.toMatchObject({ city: "Surat", state: "Gujarat" });
  });

  it("reuses the token and caches results per PIN", async () => {
    fetchMock.mockResolvedValueOnce(reply({ token: "tok" })).mockImplementation(async () => reply(couriers(4)));
    const { checkPincodeServiceability } = await load();
    await checkPincodeServiceability("110001");
    await checkPincodeServiceability("110001");
    await checkPincodeServiceability("400001");
    expect(fetchMock).toHaveBeenCalledTimes(3); // 1 login + 2 distinct PINs
  });

  it("treats Shiprocket's body-level 404 as not serviceable", async () => {
    fetchMock.mockResolvedValueOnce(reply({ token: "tok" })).mockResolvedValueOnce(reply({ status: 404, message: "No courier service available between 395003 and 999999" }));
    const { checkPincodeServiceability } = await load();
    await expect(checkPincodeServiceability("999999")).resolves.toEqual({ serviceable: false });
  });

  it("signs in again once when the token is rejected", async () => {
    fetchMock
      .mockResolvedValueOnce(reply({ token: "old" }))
      .mockResolvedValueOnce(reply({ message: "Unauthenticated" }, 401))
      .mockResolvedValueOnce(reply({ token: "new" }))
      .mockResolvedValueOnce(reply(couriers(2)));
    const { checkPincodeServiceability } = await load();
    await expect(checkPincodeServiceability("110001")).resolves.toMatchObject({ serviceable: true, etaDays: 2 });
    expect(fetchMock.mock.calls[3]![1].headers.Authorization).toBe("Bearer new");
  });

  it("surfaces upstream failures instead of reporting a PIN as unserviceable", async () => {
    fetchMock.mockResolvedValueOnce(reply({ token: "tok" })).mockResolvedValueOnce(reply({ status: 422, message: "Weight cannot be zero." }));
    const { checkPincodeServiceability } = await load();
    await expect(checkPincodeServiceability("110001")).rejects.toMatchObject({ status: 502 });
  });
});

describe("shiprocket courier choice", () => {
  const fetchMock = vi.fn();
  const rateReply = (...couriers: Array<{ id: number; rate: number; days: number }>) => reply({
    status: 200,
    data: { available_courier_companies: couriers.map(({ id, rate, days }) => ({ courier_company_id: id, courier_name: `Courier ${id}`, rate, etd_hours: days * 24, estimated_delivery_days: days })) },
  });
  const parcel = { weightKg: 0.25, lengthCm: 17, widthCm: 11, heightCm: 11 };

  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
    vi.stubEnv("SHIPROCKET_API_EMAIL", "api@example.com");
    vi.stubEnv("SHIPROCKET_API_PASSWORD", "pa#ss");
    vi.stubEnv("SHIPROCKET_PICKUP_PINCODE", "395003");
  });
  afterEach(() => {
    fetchMock.mockReset();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("lists every valid courier cheapest first for checkout delivery choices", async () => {
    fetchMock.mockResolvedValueOnce(reply({ token: "tok" })).mockResolvedValueOnce(rateReply({ id: 1, rate: 489.24, days: 2 }, { id: 2, rate: 240.5, days: 4 }, { id: 3, rate: 120, days: 6 }));
    const { quoteShiprocketRates } = await load();
    await expect(quoteShiprocketRates("400001", parcel)).resolves.toEqual({
      rates: [
        { courierId: 3, title: "Courier 3", amount: "120.00", etaHours: 144 },
        { courierId: 2, title: "Courier 2", amount: "240.50", etaHours: 96 },
        { courierId: 1, title: "Courier 1", amount: "489.24", etaHours: 48 },
      ],
    });
  });

  it("returns valid rates even when no courier delivers within four days", async () => {
    fetchMock.mockResolvedValueOnce(reply({ token: "tok" })).mockResolvedValueOnce(rateReply({ id: 4, rate: 100, days: 7 }, { id: 5, rate: 300, days: 5 }));
    const { quoteShiprocketRates } = await load();
    await expect(quoteShiprocketRates("781008", parcel)).resolves.toMatchObject({
      rates: [
        { courierId: 4, amount: "100.00", etaHours: 168 },
        { courierId: 5, amount: "300.00", etaHours: 120 },
      ],
    });
  });
});
