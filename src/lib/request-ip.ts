import { headers } from "next/headers";

const IP_PATTERN = /^[0-9a-fA-F:.]+$/;

function validIp(value: string | null | undefined): string | undefined {
  const candidate = value?.trim();
  return candidate && candidate.length <= 64 && IP_PATTERN.test(candidate) ? candidate : undefined;
}

/**
 * The visitor's IP address, for rate limits and Shopify's buyer IP.
 * Netlify sets `x-nf-client-connection-ip` from the TCP connection, so a visitor cannot forge it.
 * `X-Forwarded-For` and `X-Real-IP` are visitor-controlled on Netlify, so they are only trusted in local development.
 */
export function clientIpFromHeaders(requestHeaders: Pick<Headers, "get">, production = process.env.NODE_ENV === "production"): string | undefined {
  const platformIp = validIp(requestHeaders.get("x-nf-client-connection-ip"));
  if (platformIp || production) return platformIp;
  return validIp(requestHeaders.get("x-forwarded-for")?.split(",", 1)[0]) || validIp(requestHeaders.get("x-real-ip"));
}

export async function requestBuyerIp(): Promise<string | undefined> {
  return clientIpFromHeaders(await headers());
}
