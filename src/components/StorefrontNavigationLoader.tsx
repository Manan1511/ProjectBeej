"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { waitForImageReady } from "@/lib/image-ready";

const HERO_BANNER_SELECTOR = ".about-hero-image, .artifact-shop-hero > img, .catalog-hero > img, .artifact-home-hero .hero-frame img, .artifact-cart-empty img, .cart-thumb img";
const CURTAIN_DELAY_MS = 60;
const READY_TIMEOUT_MS = 6_000;

export function findCriticalBannerImages(root: ParentNode | null): HTMLImageElement[] {
  if (!root) return [];
  return [...root.querySelectorAll<HTMLImageElement>(HERO_BANNER_SELECTOR)];
}

export function hasPendingBannerImages(images: ReadonlyArray<Pick<HTMLImageElement, "complete" | "naturalWidth">>): boolean {
  return images.some((img) => !img.complete || img.naturalWidth === 0);
}

export function StorefrontNavigationLoader({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const stageRef = useRef<HTMLDivElement>(null);
  const tokenRef = useRef(0);
  const curtainTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const settleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [phase, setPhase] = useState<"idle" | "loading" | "finishing">("idle");
  const [showCurtain, setShowCurtain] = useState(false);

  useEffect(() => {
    const clearTimers = () => {
      if (curtainTimerRef.current) {
        clearTimeout(curtainTimerRef.current);
        curtainTimerRef.current = null;
      }
      if (settleTimerRef.current) {
        clearTimeout(settleTimerRef.current);
        settleTimerRef.current = null;
      }
    };

    const beginLoading = (immediateCurtain: boolean) => {
      clearTimers();
      setPhase("loading");
      if (immediateCurtain) {
        setShowCurtain(true);
      } else {
        curtainTimerRef.current = setTimeout(() => {
          setShowCurtain(true);
        }, CURTAIN_DELAY_MS);
      }
    };

    const finishLoading = (token: number) => {
      if (tokenRef.current !== token) return;
      clearTimers();
      setShowCurtain(false);
      setPhase((current) => (current === "idle" ? "idle" : "finishing"));
      settleTimerRef.current = setTimeout(() => {
        if (tokenRef.current === token) setPhase("idle");
      }, 220);
    };

    const checkCurrentRouteImages = () => {
      const token = ++tokenRef.current;
      const images = findCriticalBannerImages(stageRef.current);
      if (!hasPendingBannerImages(images)) {
        finishLoading(token);
        return;
      }
      beginLoading(true);
      const timeout = new Promise<void>((resolve) => setTimeout(resolve, READY_TIMEOUT_MS));
      void Promise.race([Promise.all(images.map(waitForImageReady)), timeout]).then(() => finishLoading(token));
    };

    checkCurrentRouteImages();

    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      const link = target.closest<HTMLAnchorElement>("a[href]");
      if (!link || link.target || link.hasAttribute("download")) return;
      const url = new URL(link.href, window.location.href);
      if (url.origin !== window.location.origin || url.pathname === window.location.pathname) return;
      tokenRef.current += 1;
      beginLoading(false);
    };

    const onPopState = () => {
      tokenRef.current += 1;
      beginLoading(false);
    };

    document.addEventListener("click", onClick, true);
    window.addEventListener("popstate", onPopState);
    return () => {
      document.removeEventListener("click", onClick, true);
      window.removeEventListener("popstate", onPopState);
      clearTimers();
    };
  }, [pathname]);

  return (
    <>
      <div
        className={`route-progress-bar route-progress-${phase}`}
        role="progressbar"
        aria-label="Page loading"
        aria-hidden={phase === "idle"}
      />
      <div className={showCurtain ? "route-stage route-stage-hidden" : "route-stage"} ref={stageRef} aria-busy={showCurtain}>
        {children}
      </div>
      {showCurtain ? (
        <div className="route-loading-curtain" role="status" aria-live="polite">
          <div className="route-loading-card">
            <span className="route-loading-spinner" aria-hidden="true" />
            <span>Loading page…</span>
          </div>
        </div>
      ) : null}
    </>
  );
}
