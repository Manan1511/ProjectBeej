import { z } from "zod";

const indianPhone = z.string().trim().min(10).max(18).transform((value) => value.replace(/[^\d]/g, "")).transform((digits, context) => {
  const national = digits.startsWith("91") && digits.length === 12 ? digits.slice(2) : digits;
  if (!/^[6-9]\d{9}$/.test(national)) {
    context.addIssue({ code: "custom", message: "Enter a valid Indian mobile number." });
    return z.NEVER;
  }
  return national;
});

export const cashfreeBuyerSchema = z.object({
  firstName: z.string().trim().min(1, "Enter your first name.").max(80, "First name must be 80 characters or fewer."),
  lastName: z.string().trim().min(1, "Enter your last name.").max(80, "Last name must be 80 characters or fewer."),
  email: z.string().trim().min(1, "Enter your email address.").email("Enter a valid email address.").max(254, "Email must be 254 characters or fewer.").transform((value) => value.toLowerCase()),
  phone: z.string().trim().min(10, "Enter a valid Indian mobile number.").max(18, "Enter a valid Indian mobile number.").pipe(indianPhone),
}).strict();

export const cashfreeAddressSchema = z.object({
  address1: z.string().trim().min(4, "Enter your street address (at least 4 characters).").max(200, "Address must be 200 characters or fewer."),
  address2: z.string().trim().max(200, "Address must be 200 characters or fewer.").optional().default(""),
  city: z.string().trim().min(2, "Enter your city.").max(100, "City must be 100 characters or fewer."),
  province: z.string().trim().min(2, "Enter your state or region.").max(100, "State or region must be 100 characters or fewer."),
  zip: z.string().trim().regex(/^\d{6}$/, "Enter a valid six-digit PIN code."),
}).strict();

export const cashfreeCheckoutFieldNames = ["firstName", "lastName", "email", "phone", "address1", "address2", "city", "province", "zip"] as const;
export type CashfreeCheckoutField = typeof cashfreeCheckoutFieldNames[number];

export function checkoutValidationErrors(issues: ReadonlyArray<{ path: ReadonlyArray<PropertyKey>; message: string }>) {
  const allowedFields = new Set<string>(cashfreeCheckoutFieldNames);
  const fieldErrors: Partial<Record<CashfreeCheckoutField, string>> = {};
  for (const issue of issues) {
    const field = issue.path.at(-1);
    if (typeof field === "string" && allowedFields.has(field) && !fieldErrors[field as CashfreeCheckoutField]) {
      fieldErrors[field as CashfreeCheckoutField] = issue.message;
    }
  }
  return {
    error: Object.keys(fieldErrors).length ? "Check the highlighted details and try again." : issues[0]?.message || "Check your checkout details and try again.",
    fieldErrors,
  };
}

const deliverySelectionsSchema = z.array(z.object({
  deliveryGroupId: z.string().min(1).max(200),
  deliveryOptionHandle: z.string().min(1).max(500),
}).strict()).min(1).max(10);

export const cashfreeShippingOptionsSchema = z.object({
  source: z.enum(["bag", "buy-now"]).default("bag"),
  buyer: cashfreeBuyerSchema,
  address: cashfreeAddressSchema,
  deliverySelections: deliverySelectionsSchema.optional(),
}).strict();

export const cashfreeCreateOrderSchema = z.object({
  source: z.enum(["bag", "buy-now"]).default("bag"),
  buyer: cashfreeBuyerSchema,
  address: cashfreeAddressSchema,
  deliverySelections: deliverySelectionsSchema,
  attemptId: z.string().uuid(),
}).strict();

export function checkoutRequestIsSameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  try {
    const incomingUrl = new URL(request.url);
    const originUrl = new URL(origin);
    const host = request.headers.get("host")?.trim()
      || request.headers.get("x-forwarded-host")?.split(",", 1)[0]?.trim()
      || incomingUrl.host;
    const forwardedProtocol = request.headers.get("x-forwarded-proto")?.split(",", 1)[0]?.trim();
    const protocol = forwardedProtocol ? `${forwardedProtocol.replace(/:$/, "")}:` : incomingUrl.protocol;

    if (protocol !== "http:" && protocol !== "https:") return false;
    return originUrl.origin === new URL(`${protocol}//${host}`).origin;
  } catch {
    return false;
  }
}

export async function readBoundedCheckoutJson(request: Request, maxBytes = 12_000): Promise<{ ok: true; value: unknown } | { ok: false; status: 400 | 413 }> {
  const declaredLength = Number(request.headers.get("content-length") || 0);
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) return { ok: false, status: 413 };
  if (!request.body) return { ok: false, status: 400 };

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        return { ok: false, status: 413 };
      }
      chunks.push(value);
    }
  } catch {
    return { ok: false, status: 400 };
  }

  try {
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    return { ok: true, value: JSON.parse(new TextDecoder().decode(bytes)) as unknown };
  } catch {
    return { ok: false, status: 400 };
  }
}

export function checkoutPublicError(error: unknown): { message: string; status: number } {
  if (error && typeof error === "object" && "status" in error && typeof error.status === "number"
    && "message" in error && typeof error.message === "string") {
    return { message: error.message, status: error.status };
  }
  return { message: "Checkout could not be prepared. Try again or use Shopify checkout.", status: 502 };
}
