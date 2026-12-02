import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const globalStyles = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");

describe("responsive home layout", () => {
  it("keeps uniform spacing across every marquee phrase and separator dot", () => {
    const benefits = globalStyles.match(/\.artifact-benefits\s*\{([^}]*)\}/)?.[1] ?? "";
    const track = globalStyles.match(/\.artifact-benefit-track\s*\{([^}]*)\}/)?.[1] ?? "";
    const item = globalStyles.match(/\.artifact-benefit-item\s*\{([^}]*)\}/)?.[1] ?? "";

    expect(benefits).toMatch(/--benefit-gap:\s*clamp\(28px,\s*3vw,\s*40px\)/);
    expect(track).toMatch(/margin-left:\s*0/);
    expect(item).toMatch(/flex:\s*0\s+0\s+auto/);
    expect(item).toMatch(/gap:\s*var\(--benefit-gap\)/);
    expect(item).toMatch(/padding-inline-end:\s*var\(--benefit-gap\)/);
  });

  it("scales the mobile squad portraits to the same visual height", () => {
    const portraitRule = globalStyles.match(/\.artifact-team \.squad-card-art \.squad-card-mascot\s*\{([^}]*)\}/)?.[1] ?? "";
    const toneRules = ["cheese", "salt-pepper"].map((tone) =>
      globalStyles.match(new RegExp(`\\.artifact-team \\.squad-card\\[data-squad-tone="${tone}"\\] \\.squad-card-mascot\\s*\\{([^}]*)\\}`))?.[1] ?? "",
    );

    expect(portraitRule).toMatch(/scale\(var\(--squad-mascot-scale,\s*1\)\)/);
    expect(toneRules.every((rule) => /--squad-mascot-scale:\s*(?:0)?\.\d+/.test(rule))).toBe(true);
  });

  it("fades homepage product cards to their alternate image on hover", () => {
    expect(globalStyles).toMatch(/\.artifact-featured \.product-card-image \.product-hover-photo\s*\{[^}]*display:\s*none[^}]*opacity:\s*0/);
    expect(globalStyles).toMatch(/@media \(hover: hover\) and \(pointer: fine\)\s*\{[\s\S]*?\.artifact-featured \.product-card-image \.product-hover-photo\s*\{[^}]*display:\s*block/);
    expect(globalStyles).toMatch(/\.artifact-featured \.product-card-image:hover \.product-hover-photo\s*\{[^}]*opacity:\s*1/);
    expect(globalStyles).toMatch(/\.artifact-featured \.product-card-image:hover \.product-photo\s*\{[^}]*opacity:\s*0/);
    expect(globalStyles).toMatch(/\.artifact-shop-grid \.product-card-image \.product-hover-photo\s*\{[^}]*display:\s*none[^}]*opacity:\s*0/);
    expect(globalStyles).toMatch(/@media \(hover: hover\) and \(pointer: fine\)\s*\{[\s\S]*?\.artifact-shop-grid \.product-card-image \.product-hover-photo\s*\{[^}]*display:\s*block/);
  });

  it("aligns the homepage hero, team, and featured products to one desktop content frame", () => {
    const hero = globalStyles.match(/\.artifact-home-inner\s*\{([^}]*)\}/)?.[1] ?? "";
    const sections = globalStyles.match(/\.artifact-team,\s*\.artifact-featured,\s*\.artifact-community\s*\{([^}]*)\}/)?.[1] ?? "";

    expect(hero).toMatch(/width:\s*min\(100%,\s*1440px\)/);
    expect(sections).toMatch(/width:\s*min\(100%,\s*1440px\)/);
    expect(sections).toMatch(/padding:\s*clamp\([^;]+\)\s+clamp\(20px,\s*5vw,\s*64px\)/);
    expect(globalStyles).not.toMatch(/\.artifact-team\s*\{\s*width:\s*min\(100%,\s*1600px\)/);
  });

  it("keeps the mobile navigation in a symmetric three-column layout", () => {
    const navRules = [...globalStyles.matchAll(/\.nav-wrap\s*\{([^}]*)\}/g)].map((match) => match[1]);
    const logoRules = [...globalStyles.matchAll(/\.brand-mark\s*\{([^}]*)\}/g)].map((match) => match[1]);
    const lastNavRule = navRules.at(-1) ?? "";
    const lastLogoRule = logoRules.at(-1) ?? "";

    expect(lastNavRule).toMatch(/grid-template-columns:\s*minmax\(42px,\s*1fr\)\s+minmax\(90px,\s*125px\)\s+minmax\(42px,\s*1fr\)/);
    expect(lastNavRule).toMatch(/env\(safe-area-inset-left\)/);
    expect(lastNavRule).toMatch(/env\(safe-area-inset-right\)/);
    expect(lastLogoRule).toMatch(/width:\s*min\(125px,\s*100%\)/);
  });

  it("keeps hero preloads out of layout and paints them only after they load", () => {
    const preload = globalStyles.match(/\.hero-image-preloader\s*\{([^}]*)\}/)?.[1] ?? "";

    expect(preload).toMatch(/position:\s*absolute/);
    expect(preload).toMatch(/width:\s*1px/);
    expect(preload).toMatch(/height:\s*1px/);
    expect(preload).toMatch(/overflow:\s*hidden/);
  });
});
