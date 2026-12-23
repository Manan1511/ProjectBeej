import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SiteHeader } from "./SiteHeader";

describe("site navigation", () => {
  it("reserves the reference outline bag badge until the private cart loads", async () => {
    const markup = renderToStaticMarkup(SiteHeader());

    expect(markup).toContain('class="bag-icon"');
    expect(markup).toContain('aria-label="Bag, loading"');
    expect(markup).toContain('class="bag-count">');
    expect(markup).not.toContain("Bag <span");
  });

  it("renders the bag immediately without waiting for a server-side cart count", () => {
    const markup = renderToStaticMarkup(SiteHeader());

    expect(markup).toContain('aria-label="Bag, loading"');
    expect(markup).not.toContain('class="bag-count">0</span>');
  });

  it("shows the announcement bar only when there is text to show", () => {
    expect(renderToStaticMarkup(SiteHeader())).not.toContain('class="announcement"');
    expect(renderToStaticMarkup(SiteHeader({ settings: { announcement: "" } }))).not.toContain('class="announcement"');
    expect(renderToStaticMarkup(SiteHeader({ settings: { announcement: "New flavour out now" } }))).toContain('<div class="announcement">New flavour out now</div>');
    expect(renderToStaticMarkup(SiteHeader({ settings: { announcement: "New flavour out now", visibility: { announcement: false } } }))).not.toContain('class="announcement"');
  });
});
