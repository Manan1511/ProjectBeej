import { createHash } from "node:crypto";
import { requestBuyerIp } from "@/lib/request-ip";
import { consumeDurableRateLimit } from "@/lib/tracking-store";

/** Per-visitor limit for public endpoints that spend a paid third-party API quota. Fails open if the limiter is down. */
export async function allowIpRequest(scope: string, limit: number, windowSeconds = 60): Promise<boolean> {
  try {
    const ip = await requestBuyerIp();
    if (!ip) return true;
    const bucket = createHash("sha256").update(`${scope}:${ip.toLowerCase()}`).digest("hex");
    return await consumeDurableRateLimit(bucket, { limit, windowSeconds });
  } catch {
    return true;
  }
}
