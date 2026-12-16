import { createHmac } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { readStoredBuyNowCartId, readStoredCartId } from "@/lib/cart-cookie";
import { checkoutRequestIsSameOrigin, readBoundedCheckoutJson } from "@/lib/cashfree-checkout-handler";
import { getGeoapifyKey, suggestIndianAddresses } from "@/lib/geoapify-address";
import { requestBuyerIp } from "@/lib/request-ip";
import { consumeDurableRateLimit } from "@/lib/tracking-store";

const searchSchema = z.object({
  query: z.string().trim().min(4).max(200),
  source: z.enum(["bag", "buy-now"]),
}).strict();
const headers = { "Cache-Control": "private, no-store, max-age=0" };

function empty(status: number) {
  return NextResponse.json({ suggestions: [] }, { status, headers });
}

export async function POST(request: NextRequest) {
  if (!checkoutRequestIsSameOrigin(request)) return empty(403);
  const key = getGeoapifyKey();
  if (!key) return empty(503);
  const body = await readBoundedCheckoutJson(request, 1500);
  if (!body.ok) return empty(body.status);
  const parsed = searchSchema.safeParse(body.value);
  if (!parsed.success) return empty(400);
  const { query, source } = parsed.data;
  const cartId = source === "buy-now" ? await readStoredBuyNowCartId() : await readStoredCartId();
  if (!cartId) return empty(403);

  try {
    const subject = await requestBuyerIp() || cartId;
    const bucket = createHmac("sha256", key).update(`address-suggestions:${subject}`).digest("hex");
    if (!await consumeDurableRateLimit(bucket, { limit: 30, windowSeconds: 60 })) return empty(429);
    if (request.signal.aborted) return empty(408);
    const suggestions = await suggestIndianAddresses(query, key, request.signal);
    return NextResponse.json({ suggestions }, { headers });
  } catch {
    return empty(503);
  }
}
