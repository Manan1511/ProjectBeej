import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/lib/shiprocket", async () => {
  class ShiprocketError extends Error {
    constructor(message: string, readonly status: number) { super(message); }
  }
  return { ShiprocketError, checkPincodeServiceability: vi.fn() };
});

import { checkPincodeServiceability, ShiprocketError } from "@/lib/shiprocket";
import { POST } from "./route";

const check = vi.mocked(checkPincodeServiceability);
const post = (body: unknown, origin: string | null = "https://projectbeej.com") => POST(new NextRequest("https://projectbeej.com/api/shipping/pincode", {
  method: "POST",
  headers: { "Content-Type": "application/json", host: "projectbeej.com", ...(origin ? { origin } : {}) },
  body: JSON.stringify(body),
}));

afterEach(() => check.mockReset());

describe("POST /api/shipping/pincode", () => {
  it("rejects cross-origin and malformed requests before calling Shiprocket", async () => {
    expect((await post({ pin: "110001" }, "https://evil.example")).status).toBe(403);
    expect((await post({ pin: "11000" })).status).toBe(400);
    expect((await post({ pin: "110001", extra: 1 })).status).toBe(400);
    expect(check).not.toHaveBeenCalled();
  });

  it("returns the serviceability result without caching it", async () => {
    check.mockResolvedValue({ serviceable: true, city: "Delhi", state: "Delhi", etaDays: 4 });
    const response = await post({ pin: "110001" });
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toContain("no-store");
    expect(await response.json()).toEqual({ serviceable: true, city: "Delhi", state: "Delhi", etaDays: 4 });
    expect(check).toHaveBeenCalledWith("110001");
  });

  it("reports an unavailable check without leaking upstream detail", async () => {
    check.mockRejectedValue(new ShiprocketError("Shiprocket sign-in failed.", 502));
    const response = await post({ pin: "110001" });
    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ error: "PIN code check is unavailable right now." });
  });
});
