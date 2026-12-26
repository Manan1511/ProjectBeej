import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { checkoutRequestIsSameOrigin, readBoundedCheckoutJson } from "@/lib/cashfree-checkout-handler";
import { allowIpRequest } from "@/lib/ip-rate-limit";
import { checkPincodeServiceability, ShiprocketError } from "@/lib/shiprocket";

export const dynamic = "force-dynamic";

const pincodeSchema = z.object({ pin: z.string().trim().regex(/^\d{6}$/, "Enter a valid six-digit PIN code.") }).strict();

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store, max-age=0" } });
}

export async function POST(request: NextRequest) {
  if (!checkoutRequestIsSameOrigin(request)) return json({ error: "Invalid request origin." }, 403);
  const body = await readBoundedCheckoutJson(request, 1_000);
  if (!body.ok) return json({ error: "Enter a valid six-digit PIN code." }, body.status);
  const parsed = pincodeSchema.safeParse(body.value);
  if (!parsed.success) return json({ error: parsed.error.issues[0]?.message ?? "Enter a valid six-digit PIN code." }, 400);

  if (!await allowIpRequest("pincode", 30)) return json({ error: "Too many PIN code checks. Wait a minute, then try again." }, 429);
  try {
    return json(await checkPincodeServiceability(parsed.data.pin));
  } catch (error) {
    if (error instanceof ShiprocketError) return json({ error: "PIN code check is unavailable right now." }, error.status === 503 ? 503 : 502);
    return json({ error: "PIN code check is unavailable right now." }, 502);
  }
}
