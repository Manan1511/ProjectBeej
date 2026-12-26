import { describe, expect, it } from "vitest";
import { clientIpFromHeaders } from "./request-ip";

const from = (values: Record<string, string>) => new Headers(values);

describe("client IP", () => {
  it("uses the Netlify connection IP and ignores a forged X-Forwarded-For in production", () => {
    expect(clientIpFromHeaders(from({ "x-nf-client-connection-ip": "198.51.100.4", "x-forwarded-for": "203.0.113.7" }), true)).toBe("198.51.100.4");
    expect(clientIpFromHeaders(from({ "x-forwarded-for": "203.0.113.7", "x-real-ip": "203.0.113.8" }), true)).toBeUndefined();
  });

  it("falls back to forwarded headers only in local development", () => {
    expect(clientIpFromHeaders(from({ "x-forwarded-for": "127.0.0.1, 10.0.0.1" }), false)).toBe("127.0.0.1");
  });

  it("rejects values that are not IP addresses", () => {
    expect(clientIpFromHeaders(from({ "x-nf-client-connection-ip": "evil<script>" }), true)).toBeUndefined();
  });
});
