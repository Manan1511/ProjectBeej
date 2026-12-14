import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AdminPreviewControls } from "@/components/admin/AdminPreviewControls";
import { createShopifyAdminContentStore } from "@/lib/admin-content-shopify";
import { getAdminContentState } from "@/lib/admin-content-store";

export const metadata: Metadata = { title: "Draft preview", robots: { index: false, follow: false, noarchive: true } };

type Props = { searchParams: Promise<{ page?: string }> };

export default async function AdminPreviewPage({ searchParams }: Props) {
  const [{ page = "home" }, state] = await Promise.all([searchParams, getAdminContentState(createShopifyAdminContentStore())]);
  if (page !== "home" && page !== "shop" && page !== "about") notFound();
  const label = page === "about" ? "Our Story" : page === "home" ? "Home" : "Shop";

  return <AdminPreviewControls page={page} section={label} hasConflict={state.conflict} />;
}
