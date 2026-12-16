import "server-only";

export type AddressSuggestion = {
  label: string;
  address1: string;
  city?: string;
  province?: string;
  zip?: string;
};

export function getGeoapifyKey(): string | undefined {
  return process.env.GEOAPIFY_API_KEY?.trim() || undefined;
}

function trimmed(value: unknown, maxLength: number): string | undefined {
  return typeof value === "string" ? value.trim().slice(0, maxLength) || undefined : undefined;
}

function addressSuggestion(value: unknown): AddressSuggestion | null {
  if (!value || typeof value !== "object") return null;
  const result = value as Record<string, unknown>;
  if (result.country_code !== "in") return null;
  const address1 = trimmed(result.address_line1, 200);
  const label = trimmed(result.formatted, 500);
  if (!address1 || address1.length < 4 || !label) return null;

  const city = trimmed(result.city, 100) || trimmed(result.town, 100) || trimmed(result.village, 100) || trimmed(result.municipality, 100);
  const province = trimmed(result.state, 100);
  const pin = trimmed(result.postcode, 30);
  return { address1, label, city, province, zip: pin && /^\d{6}$/.test(pin) ? pin : undefined };
}

export async function suggestIndianAddresses(query: string, key: string, signal: AbortSignal): Promise<AddressSuggestion[]> {
  const url = new URL("https://api.geoapify.com/v1/geocode/autocomplete");
  url.search = new URLSearchParams({
    text: query,
    filter: "countrycode:in",
    format: "json",
    limit: "5",
    apiKey: key,
  }).toString();
  const response = await fetch(url, {
    cache: "no-store",
    signal: AbortSignal.any([signal, AbortSignal.timeout(3000)]),
  });
  if (!response.ok) throw new Error("Geoapify suggestions are unavailable.");
  const payload = await response.json() as { results?: unknown } | null;
  if (!Array.isArray(payload?.results)) throw new Error("Geoapify returned an invalid address response.");

  const suggestions = new Map<string, AddressSuggestion>();
  for (const result of payload.results.slice(0, 5)) {
    const suggestion = addressSuggestion(result);
    if (suggestion && !suggestions.has(suggestion.label)) suggestions.set(suggestion.label, suggestion);
  }
  return [...suggestions.values()];
}
