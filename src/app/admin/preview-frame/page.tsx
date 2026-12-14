import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { AdminPreviewFrameGuard } from "@/components/admin/AdminPreviewFrameGuard";
import { SiteHeader } from "@/components/SiteHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { HomePageContent } from "@/app/(storefront)/page";
import { ShopPageContent } from "@/app/(storefront)/shop/page";
import { AboutPageContent } from "@/app/(storefront)/about/page";
import { getRequestCachedSiteSettings } from "@/lib/storefront";
import { createShopifyAdminContentStore } from "@/lib/admin-content-shopify";
import { getAdminContentState } from "@/lib/admin-content-store";
import { mergeAdminContent } from "@/lib/admin-content";
import { isCurrentAdminAuthenticated } from "@/lib/admin-auth";
import type { SiteSettings } from "@/lib/types";

export const metadata: Metadata = { title: "Draft preview frame", robots: { index: false, follow: false, noarchive: true } };

type Props = { searchParams: Promise<{ page?: string }> };

/** The storefront page rendered with the saved draft, meant to sit inside the admin preview iframe so its media queries follow the frame width. */
export default async function AdminPreviewFramePage({ searchParams }: Props) {
  if (!await isCurrentAdminAuthenticated()) redirect("/admin/login");
  const [{ page = "home" }, [published, state]] = await Promise.all([
    searchParams,
    Promise.all([getRequestCachedSiteSettings(), getAdminContentState(createShopifyAdminContentStore())]),
  ]);
  if (page !== "home" && page !== "shop" && page !== "about") notFound();
  const settings = mergeAdminContent(published as Record<string, unknown>, state.draft) as SiteSettings;
  const pageContent = page === "home"
    ? await HomePageContent({ settingsOverride: settings, previewMode: true })
    : page === "shop"
      ? await ShopPageContent({ searchParams: Promise.resolve({}), settingsOverride: settings, previewMode: true })
      : await AboutPageContent({ settingsOverride: settings });

  return <AdminPreviewFrameGuard>
    <SiteHeader settings={settings} preview />
    {pageContent}
    <SiteFooter settings={settings} preview />
  </AdminPreviewFrameGuard>;
}
