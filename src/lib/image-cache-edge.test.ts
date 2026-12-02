import { describe, expect, it } from "vitest";
import imageCache, { config, IMAGE_CACHE_CONTROL } from "../../netlify/edge-functions/image-cache";

const run = (response: Response) => imageCache(new Request("https://projectbeej.com/_next/image?url=%2Fa.jpg&w=640&q=75"), { next: async () => response });

describe("image cache edge function", () => {
  it("runs only for optimised images", () => {
    expect(config.path).toBe("/_next/image");
  });

  it("gives successful and not-modified image responses a browser cache lifetime", async () => {
    const ok = await run(new Response("img", { status: 200, headers: { "Cache-Control": "public,max-age=0,must-revalidate" } }));
    expect(ok.headers.get("Cache-Control")).toBe(IMAGE_CACHE_CONTROL);
    const notModified = await run(new Response(null, { status: 304 }));
    expect(notModified.headers.get("Cache-Control")).toBe(IMAGE_CACHE_CONTROL);
  });

  it("leaves errors uncached", async () => {
    const missing = await run(new Response("nope", { status: 400, headers: { "Cache-Control": "no-store" } }));
    expect(missing.headers.get("Cache-Control")).toBe("no-store");
  });
});
