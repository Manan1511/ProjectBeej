const SHIPROCKET_API = "https://apiv2.shiprocket.in/v1/external";
const REQUEST_TIMEOUT_MS = 8_000;
// Shiprocket tokens last 10 days; refresh a day early.
const TOKEN_TTL_MS = 9 * 24 * 60 * 60 * 1000;
const RESULT_TTL_MS = 60 * 60 * 1000;
const RESULT_CACHE_LIMIT = 500;

export type PincodeCheck =
  | { serviceable: true; city: string; state: string; etaDays: number | null }
  | { serviceable: false };

export class ShiprocketError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

type ShiprocketConfig = { email: string; password: string; pickupPincode: string; weightKg: number };

// Plain values only: tolerate a pasted "# comment" after the number, but never touch the password.
const plainValue = (value: string | undefined) => (value ?? "").split("#", 1)[0]!.trim();

export function getShiprocketConfig(): ShiprocketConfig | null {
  const email = process.env.SHIPROCKET_API_EMAIL?.trim();
  const password = process.env.SHIPROCKET_API_PASSWORD;
  const pickupPincode = plainValue(process.env.SHIPROCKET_PICKUP_PINCODE);
  const weightKg = Number.parseFloat(plainValue(process.env.SHIPROCKET_DEFAULT_WEIGHT_KG) || "0.25");
  if (!email || !password || !/^\d{6}$/.test(pickupPincode) || !(weightKg > 0)) return null;
  return { email, password, pickupPincode, weightKg };
}

let cachedToken: { value: string; expiresAt: number } | null = null;
let pendingLogin: Promise<string> | null = null;
const results = new Map<string, { value: PincodeCheck; expiresAt: number }>();

async function shiprocketFetch(url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, { ...init, cache: "no-store", signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  } catch {
    throw new ShiprocketError("Shiprocket could not be reached.", 502);
  }
}

function login(config: ShiprocketConfig): Promise<string> {
  pendingLogin ??= (async () => {
    const response = await shiprocketFetch(`${SHIPROCKET_API}/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: config.email, password: config.password }),
    });
    const body = await response.json().catch(() => null) as { token?: unknown } | null;
    if (!response.ok || typeof body?.token !== "string") throw new ShiprocketError("Shiprocket sign-in failed.", 502);
    cachedToken = { value: body.token, expiresAt: Date.now() + TOKEN_TTL_MS };
    return body.token;
  })().finally(() => { pendingLogin = null; });
  return pendingLogin;
}

async function getToken(config: ShiprocketConfig, forceRefresh = false): Promise<string> {
  if (!forceRefresh && cachedToken && cachedToken.expiresAt > Date.now()) return cachedToken.value;
  return login(config);
}

type Courier = {
  city?: unknown;
  state?: unknown;
  estimated_delivery_days?: unknown;
  etd_hours?: unknown;
  courier_company_id?: unknown;
  courier_name?: unknown;
  rate?: unknown;
  blocked?: unknown;
};

export type ShiprocketParcel = { weightKg: number; lengthCm: number; widthCm: number; heightCm: number };
export type ShiprocketRate = { courierId: number; title: string; amount: string; etaHours: number };

// Shiprocket returns places as "DELHI", "surat" or "Gujarat" depending on the record.
function tidyPlaceName(value: string) {
  return value === value.toUpperCase() || value === value.toLowerCase()
    ? value.toLowerCase().replace(/\b[a-z]/g, (letter) => letter.toUpperCase())
    : value;
}

async function lookupCouriers(config: ShiprocketConfig, query: URLSearchParams, forceRefresh = false): Promise<Courier[]> {
  const token = await getToken(config, forceRefresh);
  const response = await shiprocketFetch(`${SHIPROCKET_API}/courier/serviceability/?${query}`, { headers: { Authorization: `Bearer ${token}` } });
  if (response.status === 401 && !forceRefresh) return lookupCouriers(config, query, true);
  const body = await response.json().catch(() => null) as { status?: unknown; data?: { available_courier_companies?: Courier[] } } | null;
  // Shiprocket answers "no courier for this route" with HTTP 200 and status 404 in the body.
  if (response.ok && body?.status === 404) return [];
  const couriers = body?.data?.available_courier_companies;
  if (!response.ok || body?.status !== 200 || !Array.isArray(couriers)) throw new ShiprocketError("Shiprocket could not check this PIN code.", 502);
  return couriers.filter((courier) => courier && typeof courier === "object");
}

function prepaidQuery(config: ShiprocketConfig, pin: string, weightKg: number) {
  return new URLSearchParams({
    pickup_postcode: config.pickupPincode,
    delivery_postcode: pin,
    weight: String(weightKg),
    cod: "0",
  });
}

async function lookup(config: ShiprocketConfig, pin: string): Promise<PincodeCheck> {
  const couriers = await lookupCouriers(config, prepaidQuery(config, pin, config.weightKg));
  if (!couriers.length) return { serviceable: false };

  const days = couriers.map((courier) => Number(courier.estimated_delivery_days)).filter((value) => Number.isFinite(value) && value > 0);
  const first = couriers[0]!;
  return {
    serviceable: true,
    city: typeof first.city === "string" ? tidyPlaceName(first.city.trim()) : "",
    state: typeof first.state === "string" ? tidyPlaceName(first.state.trim()) : "",
    etaDays: days.length ? Math.min(...days) : null,
  };
}

function positiveNumber(value: unknown): number {
  if (typeof value !== "number" && (typeof value !== "string" || !/^\d+(?:\.\d+)?$/.test(value.trim()))) return 0;
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : 0;
}

// The preselected courier is the cheapest one that delivers within this many hours (the fastest if none can).
const DEFAULT_MAX_DELIVERY_HOURS = 96;

export type ShiprocketQuote = { rates: ShiprocketRate[]; defaultCourierId: number };

export async function quoteShiprocketRates(pin: string, parcel: ShiprocketParcel): Promise<ShiprocketQuote> {
  const config = getShiprocketConfig();
  if (!config) throw new ShiprocketError("Delivery rates are temporarily unavailable. Try again shortly.", 503);
  if (!/^\d{6}$/.test(pin)) throw new ShiprocketError("Enter a valid six-digit PIN code.", 400);
  const query = prepaidQuery(config, pin, parcel.weightKg);
  query.set("length", String(parcel.lengthCm));
  query.set("breadth", String(parcel.widthCm));
  query.set("height", String(parcel.heightCm));
  const couriers = await lookupCouriers(config, query);
  if (!couriers.length) throw new ShiprocketError("We can't deliver this order to that PIN code. Try another address.", 422);

  const rates = couriers.flatMap((courier) => {
    const courierId = positiveNumber(courier.courier_company_id);
    const title = typeof courier.courier_name === "string" ? courier.courier_name.trim().slice(0, 255) : "";
    const price = positiveNumber(courier.rate);
    const paise = Math.round(price * 100);
    const etaHours = positiveNumber(courier.etd_hours) || 24 * positiveNumber(courier.estimated_delivery_days);
    if (courier.blocked === true || Number(courier.blocked) === 1 || !Number.isSafeInteger(courierId) || !courierId
      || !title || !Number.isSafeInteger(paise) || !paise || !etaHours || !Number.isFinite(etaHours)) return [];
    return [{ courierId, title, paise, etaHours }];
  }).sort((a, b) => a.paise - b.paise || a.etaHours - b.etaHours || a.courierId - b.courierId);

  const fastest = rates.reduce<(typeof rates)[number] | undefined>((best, rate) => (!best || rate.etaHours < best.etaHours ? rate : best), undefined);
  const preselected = rates.find((rate) => rate.etaHours <= DEFAULT_MAX_DELIVERY_HOURS) ?? fastest;
  if (!preselected) throw new ShiprocketError("No delivery quote is available for this order. Try again shortly.", 502);
  return {
    rates: rates.map((rate) => ({ courierId: rate.courierId, title: rate.title, amount: (rate.paise / 100).toFixed(2), etaHours: rate.etaHours })),
    defaultCourierId: preselected.courierId,
  };
}

export async function checkPincodeServiceability(pin: string): Promise<PincodeCheck> {
  const config = getShiprocketConfig();
  if (!config) throw new ShiprocketError("PIN code check is not configured.", 503);
  if (!/^\d{6}$/.test(pin)) throw new ShiprocketError("Enter a valid six-digit PIN code.", 400);

  const hit = results.get(pin);
  if (hit && hit.expiresAt > Date.now()) return hit.value;

  const value = await lookup(config, pin);
  if (results.size >= RESULT_CACHE_LIMIT) results.delete(results.keys().next().value!);
  results.set(pin, { value, expiresAt: Date.now() + RESULT_TTL_MS });
  return value;
}
