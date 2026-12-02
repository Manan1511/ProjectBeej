import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ usePathname: () => "/about" }));

import { StorefrontNavigationLoader, findCriticalBannerImages, hasPendingBannerImages } from "./StorefrontNavigationLoader";

describe("storefront navigation banner readiness", () => {
  it("renders SSR content cleanly without blocking initial HTML", () => {
    const markup = renderToStaticMarkup(
      createElement(StorefrontNavigationLoader, null, createElement("main", null, "Our story")),
    );

    expect(markup).toContain("Our story");
    expect(markup).toContain("route-progress-bar");
    expect(markup).not.toContain("route-loading-curtain");
    expect(markup).not.toContain("route-stage-hidden");
  });

  it("detects when hero banner images are still loading or decoded", () => {
    expect(hasPendingBannerImages([])).toBe(false);
    expect(hasPendingBannerImages([{ complete: true, naturalWidth: 2048 }])).toBe(false);
    expect(hasPendingBannerImages([{ complete: false, naturalWidth: 0 }])).toBe(true);
    expect(hasPendingBannerImages([{ complete: true, naturalWidth: 0 }])).toBe(true);
  });

  it("watches cart mascot and item thumbnails along with hero banners", () => {
    const matchedSelectors: string[] = [];
    const mockRoot = {
      querySelectorAll: (selector: string) => {
        matchedSelectors.push(selector);
        return [];
      },
    } as unknown as ParentNode;

    findCriticalBannerImages(mockRoot);
    expect(matchedSelectors[0]).toContain(".about-hero-image");
    expect(matchedSelectors[0]).toContain(".artifact-cart-empty img");
    expect(matchedSelectors[0]).toContain(".cart-thumb img");
  });
});
