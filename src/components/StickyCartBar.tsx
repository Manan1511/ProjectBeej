"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { cartCoordinator, useCartSnapshot } from "@/components/cart-coordinator";
import { formatINR } from "@/lib/commerce";

const HIDDEN_PATHS = ["/cart", "/checkout"];

export function StickyCartBar() {
  const pathname = usePathname();
  const router = useRouter();
  const snapshot = useCartSnapshot();
  const [opening, setOpening] = useState(false);
  const [openingPath, setOpeningPath] = useState(pathname);
  // The bar lives in the layout, so it survives navigation; clear "Opening…" once the route changes.
  if (openingPath !== pathname) {
    setOpeningPath(pathname);
    setOpening(false);
  }
  const cart = snapshot.cart;
  const count = cart?.totalQuantity || 0;

  if (!snapshot.loaded || count < 1 || HIDDEN_PATHS.some((path) => pathname === path || pathname.startsWith(`${path}/`))) return null;

  async function buyNow() {
    setOpening(true);
    try {
      await cartCoordinator.flush();
    } finally {
      router.push("/checkout");
    }
  }

  return (
    <>
      <div className="sticky-cart-spacer" aria-hidden="true" />
      <aside className="sticky-cart-bar" aria-label="Your bag">
        <p className="sticky-cart-summary">
          <strong>{count} {count === 1 ? "item" : "items"}</strong>
          <span>{formatINR(cart?.cost.subtotalAmount.amount || 0)}</span>
        </p>
        <Link className="button button-outline" href="/cart">Go to cart</Link>
        <button className="button button-dark" type="button" onClick={() => void buyNow()} disabled={opening}>{opening ? "Opening…" : "Buy now"}</button>
      </aside>
    </>
  );
}
