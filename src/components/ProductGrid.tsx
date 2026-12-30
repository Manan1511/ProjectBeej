"use client";

import Link from "next/link";
import Image from "next/image";
import type { ReactNode } from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import { cartCoordinator, describeProductVariant, useCartSnapshot } from "@/components/cart-coordinator";
import type { CartCoordinatorSnapshot } from "@/components/cart-coordinator";
import type { BeejProduct } from "@/lib/types";
import { formatINR } from "@/lib/commerce";
import { createCommerceItem, emitCommerceEvent } from "@/lib/tracking-client";

const skins: Record<string, { tint: string; mascot: string; player: string }> = {
  "peri-peri": { tint: "#F5A287", mascot: "/assets/squad-lifter-hq.png", player: "The Lifter" },
  cheese: { tint: "#FFD98E", mascot: "/assets/squad-skater-hq.png", player: "The Skater" },
  "himalayan-salt-pepper": { tint: "#F7B3BB", mascot: "/assets/himalayan-salt-pepper-mascot-balanced.png", player: "The Striker" },
  pudina: { tint: "#B9DCA3", mascot: "/assets/squad-pickleball-hq.png", player: "The Smasher" },
  "classic-makhana": { tint: "#C4D19B", mascot: "/assets/makhana-lotus.png", player: "The Original" },
};

const homeBadges: Record<string, string> = {
  "peri-peri": "Bestseller",
  cheese: "Bestseller",
  pudina: "New",
};

const productUnits: Record<string, string> = {
  "classic-makhana": "230g pouch",
};

const shopHoverImageFallbacks: Record<string, string> = {
  "peri-peri": "/assets/peri-flatlay.jpg",
  cheese: "/assets/cheese-table.jpg",
  "himalayan-salt-pepper": "/assets/himalayan-hand.jpg",
  pudina: "/assets/pudina-pop.jpg",
  "classic-makhana": "/assets/makhana-lotus.jpg",
};

function ProductCard({ product, listName, index, cartSnapshot, shopPresentation = false, previewMode = false, eagerHoverImages = false }: { product: BeejProduct; listName: string; index: number; cartSnapshot: CartCoordinatorSnapshot; shopPresentation?: boolean; previewMode?: boolean; eagerHoverImages?: boolean }) {
  const [status, setStatus] = useState("");
  const [hoverImageRequested, setHoverImageRequested] = useState(false);
  const skin = skins[product.handle] || { tint: "#D6EBC8", mascot: "/assets/seed.png", player: product.productType };
  const image = product.images[0];
  const firstAvailable = product.variants.find((variant) => variant.availableForSale);
  const ready = !previewMode && !product.preview && product.availableForSale && firstAvailable;
  const soldOut = !previewMode && !product.preview && (!product.availableForSale || !firstAvailable);
  const quantity = cartSnapshot.cart?.lines.find((line) => line.merchandise.id === firstAvailable?.id)?.quantity || 0;
  const totalQuantity = cartSnapshot.cart?.totalQuantity || 0;
  const isHomeFeatured = listName === "Home featured";
  const isEditorialCard = isHomeFeatured || shopPresentation;
  const homeBadge = isEditorialCard ? homeBadges[product.handle] : undefined;
  const hoverImage = isHomeFeatured || shopPresentation
    ? product.images[1] || (shopHoverImageFallbacks[product.handle] ? { url: shopHoverImageFallbacks[product.handle], alt: "" } : undefined)
    : undefined;
  const renderHoverImage = Boolean(hoverImage && (eagerHoverImages || hoverImageRequested));
  function changeCartQuantity(delta: number) {
    if (!firstAvailable || !ready) return;
    const changed = cartCoordinator.adjustQuantity(firstAvailable.id, delta, describeProductVariant(product, firstAvailable));
    if (changed) setStatus(delta > 0 && quantity === 0 ? "Added to your bag." : "Bag quantity updated.");
  }

  return (
    <article className={isHomeFeatured ? "product-card home-product-card" : shopPresentation ? "product-card shop-product-card" : "product-card"} style={{ "--product-tint": skin.tint } as React.CSSProperties}>
      <Link className="product-card-image" href={`/products/${product.handle}`} aria-label={`View ${product.title}`} data-hover-image-src={hoverImage?.url} onPointerEnter={() => setHoverImageRequested(true)} onFocus={() => setHoverImageRequested(true)} onClick={() => {
        if (previewMode) return;
        const item = createCommerceItem({ variantId: firstAvailable?.id || product.variants[0]?.id || "", title: product.title, price: product.price.amount, brand: "Project Beej", category: product.productType, listName, index });
        if (item) emitCommerceEvent({ name: "select_item", currency: product.price.currencyCode, items: [item], item_list_name: listName });
      }}>
        {!isEditorialCard && !hoverImage ? <Image className="product-mascot" src={skin.mascot} alt="" fill sizes="(max-width: 760px) 50vw, 25vw" /> : null}
        {image ? <Image className="product-photo" src={image.url} alt={image.alt} fill sizes="(max-width: 760px) 50vw, 25vw" /> : null}
        {hoverImage && renderHoverImage ? <Image className="product-hover-photo" src={hoverImage.url} alt="" fill sizes="(max-width: 760px) 50vw, 25vw" /> : null}
        {!isEditorialCard ? <span className="product-player">{skin.player}</span> : null}
        {soldOut ? <span className="product-sold-out-badge" role="status">Sold out</span> : homeBadge ? <span className="home-product-badge">{homeBadge}</span> : null}
        {product.preview && !isEditorialCard ? <span className="draft-price-flag">Preview</span> : null}
      </Link>
      <div className="product-card-copy">
        <span className="eyebrow">{product.productType}</span>
        <h3><Link href={`/products/${product.handle}`} onClick={() => {
          if (previewMode) return;
          const item = createCommerceItem({ variantId: firstAvailable?.id || product.variants[0]?.id || "", title: product.title, price: product.price.amount, brand: "Project Beej", category: product.productType, listName, index });
          if (item) emitCommerceEvent({ name: "select_item", currency: product.price.currencyCode, items: [item], item_list_name: listName });
        }}>{product.title}</Link></h3>
        {isEditorialCard ? null : <p>{product.description}</p>}
        <div className="product-card-bottom">
          <div className="home-product-cost">
            <span className="product-price">{formatINR(product.price.amount)}{product.preview && !isEditorialCard ? <small>draft</small> : null}</span>
            {isEditorialCard ? <span className="product-unit">{productUnits[product.handle] || "Jar"}</span> : null}
          </div>
          {previewMode ? <span className="unavailable-note">Preview only</span> : ready && quantity > 0 ? <div className="quantity-stepper product-card-quantity-stepper" aria-label={`Quantity for ${product.title}`}>
            <button type="button" onClick={() => changeCartQuantity(-1)} aria-label={`Decrease ${product.title} quantity`}>−</button>
            <span aria-live="polite">{quantity}</span>
            <button type="button" onClick={() => changeCartQuantity(1)} disabled={quantity >= 10 || totalQuantity >= 10} aria-label={`Increase ${product.title} quantity`}>+</button>
          </div> : ready ? <button className="card-add-button" type="button" aria-label={`Add ${product.title} to bag`} onClick={() => changeCartQuantity(1)}>{isEditorialCard ? "ADD" : "Add to bag +"}</button> : isEditorialCard ? <button className="card-add-button" type="button" aria-label={soldOut ? `${product.title} is sold out` : `Add ${product.title} once products are published`} disabled>{soldOut ? "SOLD OUT" : "ADD"}</button> : <span className="unavailable-note">{soldOut ? "Sold out" : "Setup preview"}</span>}
        </div>
        <p className="card-status" role="status">{status}</p>
      </div>
    </article>
  );
}

type FilterOption = { value: string; label: string };

function ProductFilterControl({ filterOptions, category, sort, onCategoryChange, onSortChange }: {
  filterOptions: FilterOption[];
  category: string;
  sort: string;
  onCategoryChange: (value: string) => void;
  onSortChange: (value: string) => void;
}) {
  const sortOptions = [
    { value: "featured", label: "Featured" },
    { value: "price-low", label: "Price: low to high" },
    { value: "price-high", label: "Price: high to low" },
  ];

  function closeMenu(event: React.MouseEvent<HTMLButtonElement>) {
    const menu = event.currentTarget.closest("details");
    if (menu instanceof HTMLDetailsElement) menu.open = false;
  }

  return (
    <details className="product-filter-control">
      <summary aria-label="Open filters and sorting" aria-controls="product-filter-menu">
        <svg className="product-filter-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <path d="M4 5h16l-6.4 7.2v5.2l-3.2 1.8v-7L4 5Z" />
        </svg>
      </summary>
      <div className="product-filter-menu" id="product-filter-menu">
        <div className="product-filter-menu-group" role="group" aria-label="Product categories">
          <span>Category</span>
          {filterOptions.map(({ value, label }) => (
            <button className={category === value ? "selected" : ""} type="button" key={value} aria-label={label} aria-pressed={category === value} onClick={(event) => {
              onCategoryChange(value);
              closeMenu(event);
            }}>
              {label}
            </button>
          ))}
        </div>
        <div className="product-filter-menu-group" role="group" aria-label="Sort products">
          <span>Sort by</span>
          {sortOptions.map(({ value, label }) => (
            <button className={sort === value ? "selected" : ""} type="button" key={value} aria-pressed={sort === value} onClick={(event) => {
              onSortChange(value);
              closeMenu(event);
            }}>
              {label}
            </button>
          ))}
        </div>
      </div>
    </details>
  );
}

export function ProductGrid({ products, filters = false, listName = "Product list", presentation = "default", toolbar, previewMode = false, eagerHoverImages = false }: { products: BeejProduct[]; filters?: boolean; listName?: string; presentation?: "default" | "shop"; toolbar?: ReactNode; previewMode?: boolean; eagerHoverImages?: boolean }) {
  const [category, setCategory] = useState("All snacks");
  const [sort, setSort] = useState("featured");
  const cartSnapshot = useCartSnapshot(!previewMode);
  const productGridMessage = cartSnapshot.message.startsWith("Your previous bag expired.") ? "" : cartSnapshot.message;
  const shown = useMemo(() => {
    const filtered = category === "All snacks" ? products : products.filter((product) => product.productType === category);
    if (sort === "price-low") return [...filtered].sort((a, b) => Number(a.price.amount) - Number(b.price.amount));
    if (sort === "price-high") return [...filtered].sort((a, b) => Number(b.price.amount) - Number(a.price.amount));
    return filtered;
  }, [category, products, sort]);
  const filterOptions = presentation === "shop" ? [
    { value: "All snacks", label: `All ${products.length}` },
    { value: "Roasted Makhana", label: `Roasted Makhana ${products.filter((product) => product.productType === "Roasted Makhana").length}` },
    { value: "Ready to Roast", label: `Ready to Roast ${products.filter((product) => product.productType === "Ready to Roast").length}` },
  ] : [
    { value: "All snacks", label: "All snacks" },
    { value: "Roasted Makhana", label: "Roasted" },
    { value: "Ready to Roast", label: "Ready to roast" },
  ];
  const lastListView = useRef("");

  useEffect(() => {
    if (previewMode || !shown.length) return;
    const listKey = `${listName}:${category}:${sort}:${shown.map((product) => product.id).join(",")}`;
    if (lastListView.current === listKey) return;
    lastListView.current = listKey;
    const items = shown.flatMap((product, index) => {
      const variant = product.variants.find((item) => item.availableForSale) || product.variants[0];
      const item = variant && createCommerceItem({ variantId: variant.id, title: product.title, price: variant.price.amount, brand: "Project Beej", category: product.productType, variant: variant.title, listName, index: index + 1 });
      return item ? [item] : [];
    });
    if (items.length) emitCommerceEvent({ name: "view_item_list", currency: shown[0]?.price.currencyCode, items, item_list_name: listName, item_list_id: listName.toLowerCase().replace(/[^a-z0-9]+/g, "_") });
  }, [category, listName, previewMode, shown, sort]);

  return (
    <>
      {filters ? (
        <div className={presentation === "shop" ? "catalog-controls artifact-shop-controls" : "catalog-controls"}>
          {presentation === "shop" && toolbar ? <div className="artifact-shop-search-row">
            <div className="catalog-controls-search">{toolbar}</div>
            <ProductFilterControl filterOptions={filterOptions} category={category} sort={sort} onCategoryChange={setCategory} onSortChange={setSort} />
          </div> : null}
          {presentation !== "shop" || !toolbar ? <div className="catalog-controls-trailing">
            {toolbar ? <div className="catalog-controls-search">{toolbar}</div> : null}
            <ProductFilterControl filterOptions={filterOptions} category={category} sort={sort} onCategoryChange={setCategory} onSortChange={setSort} />
          </div> : null}
        </div>
      ) : null}
      {productGridMessage ? <p className="product-grid-status form-message" role="status">{productGridMessage}</p> : null}
      {shown.length ? <div className={presentation === "shop" ? "product-grid artifact-shop-grid" : "product-grid"}>{shown.map((product, index) => <ProductCard product={product} listName={listName} index={index + 1} cartSnapshot={cartSnapshot} shopPresentation={presentation === "shop"} previewMode={previewMode} eagerHoverImages={eagerHoverImages} key={product.id} />)}</div> : (
        <div className="empty-products"><Image src="/assets/seed.png" alt="" width={54} height={54} /><h2>The pantry is sprouting</h2><p>Products will appear here when they’re published in Shopify.</p></div>
      )}
    </>
  );
}
