import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { StickyCartBar } from "./StickyCartBar";

const state = vi.hoisted(() => ({ pathname: "/", loaded: true, totalQuantity: 2 }));

vi.mock("next/navigation", () => ({ usePathname: () => state.pathname, useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/components/cart-coordinator", () => ({
  cartCoordinator: { flush: vi.fn() },
  useCartSnapshot: () => ({
    loaded: state.loaded,
    cart: { totalQuantity: state.totalQuantity, cost: { subtotalAmount: { amount: "438", currencyCode: "INR" } } },
  }),
}));

const render = () => renderToStaticMarkup(createElement(StickyCartBar));

describe("sticky cart bar", () => {
  beforeEach(() => { Object.assign(state, { pathname: "/", loaded: true, totalQuantity: 2 }); });

  it("offers the bag and checkout once something is in the bag", () => {
    const markup = render();
    expect(markup).toContain("2 items");
    expect(markup).toContain('href="/cart"');
    expect(markup).toContain("Go to cart");
    expect(markup).toContain("Buy now");
  });

  it("stays hidden for an empty or unloaded bag and on the cart and checkout pages", () => {
    state.totalQuantity = 0;
    expect(render()).toBe("");
    Object.assign(state, { totalQuantity: 1, loaded: false });
    expect(render()).toBe("");
    for (const pathname of ["/cart", "/checkout"]) {
      Object.assign(state, { pathname, loaded: true });
      expect(render()).toBe("");
    }
  });

  it("keeps the layout-level bar free of a stuck opening state by tracking the route", () => {
    const source = readFileSync(new URL("./StickyCartBar.tsx", import.meta.url), "utf8");
    expect(source).toMatch(/openingPath !== pathname[\s\S]*setOpening\(false\)/);
  });
});
