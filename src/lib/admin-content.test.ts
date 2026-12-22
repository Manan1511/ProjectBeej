import { describe, expect, it } from "vitest";
import {
  DEFAULT_ADMIN_CONTENT,
  changedAdminSections,
  contentFromSettings,
  mergeAdminContent,
  parseAdminContent,
  stableContentHash,
} from "./admin-content";
import { MAX_FEATURED_PRODUCTS } from "./admin-content-defaults";

describe("admin managed storefront content", () => {
  it("starts from the current storefront design with every optional section enabled", () => {
    expect(DEFAULT_ADMIN_CONTENT.visibility.homeAthletes).toBe(true);
    expect(DEFAULT_ADMIN_CONTENT.homeCopy.teamTitle).toBe("Snacking is a sport.");
    expect(DEFAULT_ADMIN_CONTENT.announcement).toBe("Free shipping on orders above ₹499 🌱");
    expect(DEFAULT_ADMIN_CONTENT.featuredHandles).toHaveLength(4);
  });

  it("accepts approved copy with the shipping threshold and preserves text safely", () => {
    const input = structuredClone(DEFAULT_ADMIN_CONTENT);
    input.announcement = "Free shipping on orders above ₹499 🌱";
    input.shopCopy.heroDescriptionLineOne = "Snacks made from nature's humblest ingredients.";
    input.shopCopy.heroDescriptionLineTwo = "Free shipping on orders above ₹499.";

    expect(parseAdminContent(input)).toMatchObject({ success: true, data: {
      announcement: input.announcement,
      shopCopy: input.shopCopy,
    } });
  });

  it("returns field-level errors for invalid URLs, email, and overlong copy", () => {
    const input = structuredClone(DEFAULT_ADMIN_CONTENT);
    input.contactEmail = "not-an-email";
    input.instagramUrl = "javascript:alert(1)";
    input.homeCopy.heroDescription = "x".repeat(321);

    const result = parseAdminContent(input);

    expect(result.success).toBe(false);
    if (!result.success) expect(result.errors).toMatchObject({
      contactEmail: expect.any(String),
      instagramUrl: expect.any(String),
      "homeCopy.heroDescription": expect.any(String),
    });
  });

  it("rejects duplicate featured product handles", () => {
    const input = structuredClone(DEFAULT_ADMIN_CONTENT);
    input.featuredHandles = ["cheese", "cheese", "pudina", "peri-peri", "himalayan-salt-pepper"];

    const result = parseAdminContent(input);

    expect(result.success).toBe(false);
    if (!result.success) expect(result.errors.featuredHandles).toBeTruthy();
  });

  it("accepts more than four featured products and trims anything beyond the shelf limit", () => {
    const handles = (count: number) => Array.from({ length: count }, (_, index) => `snack-${index + 1}`);
    const withHandles = (featuredHandles: string[]) => parseAdminContent({ ...structuredClone(DEFAULT_ADMIN_CONTENT), featuredHandles });

    const five = withHandles(handles(5));
    expect(five.success && five.data.featuredHandles).toEqual(handles(5));
    const over = withHandles(handles(MAX_FEATURED_PRODUCTS + 3));
    expect(over.success && over.data.featuredHandles).toEqual(handles(MAX_FEATURED_PRODUCTS));
  });

  it("produces a stable identity for the same content regardless of object key order", () => {
    const first = { visibility: { homeAthletes: false, homeRibbon: true }, announcement: "Hello" };
    const second = { announcement: "Hello", visibility: { homeRibbon: true, homeAthletes: false } };

    expect(stableContentHash(first)).toBe(stableContentHash(second));
  });

  it("preserves settings keys managed outside this editor", () => {
    const content = contentFromSettings({ featuredHandles: ["cheese"] });
    const merged = mergeAdminContent({
      productBadge: "New",
      legacySetting: { enabled: true },
      homeCopy: { legacyHeading: "Keep this copy" },
      visibility: { experimentalRibbon: true },
    }, content);

    expect(merged).toMatchObject({
      productBadge: "New",
      legacySetting: { enabled: true },
      featuredHandles: ["cheese"],
      homeCopy: { legacyHeading: "Keep this copy" },
      visibility: { experimentalRibbon: true },
    });
  });

  it("reports the page areas that changed", () => {
    const before = structuredClone(DEFAULT_ADMIN_CONTENT);
    const after = structuredClone(DEFAULT_ADMIN_CONTENT);
    after.visibility.homeAthletes = false;
    after.shopCopy.heroTitle = "A new shop heading";
    after.contactEmail = "team@projectbeej.com";

    expect(changedAdminSections(before, after)).toEqual(["Home", "Shop", "Shared"]);
  });

  it("keeps per-product shipping bag sizes, drops blanks, and rejects bad numbers", () => {
    const input = structuredClone(DEFAULT_ADMIN_CONTENT);
    input.packUnits = { "peri-peri": 1, "classic-makhana": 3 };
    expect(parseAdminContent(input)).toMatchObject({ success: true, data: { packUnits: { "peri-peri": 1, "classic-makhana": 3 } } });
    expect(mergeAdminContent({}, input)).toMatchObject({ packUnits: { "classic-makhana": 3 } });
    expect(changedAdminSections(DEFAULT_ADMIN_CONTENT, input)).toContain("Shared");

    for (const bad of [0, 1.5, 31, "3", null]) {
      expect(parseAdminContent({ ...input, packUnits: { "classic-makhana": bad } })).toMatchObject({ success: false, errors: { packUnits: expect.any(String) } });
    }
    expect(contentFromSettings({}).packUnits).toEqual({});
  });
});
