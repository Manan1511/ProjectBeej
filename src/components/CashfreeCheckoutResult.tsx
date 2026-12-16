"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { cartCoordinator } from "@/components/cart-coordinator";
import type { CashfreeEnvironment } from "@/lib/cashfree-core";

type ResultState = "checking" | "pending" | "processing" | "paid" | "failed" | "error";

export function CashfreeCheckoutResult({ orderId, initialMode }: { orderId: string; initialMode: CashfreeEnvironment | null }) {
  const [state, setState] = useState<ResultState>("checking");
  const [mode, setMode] = useState<CashfreeEnvironment | null>(initialMode);
  const [orderName, setOrderName] = useState("");
  const [message, setMessage] = useState("");
  const [duplicateCaptureReview, setDuplicateCaptureReview] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let attempts = 0;

    async function check() {
      attempts += 1;
      try {
        const response = await fetch(`/api/payments/cashfree/status?order_id=${encodeURIComponent(orderId)}`, { cache: "no-store", credentials: "same-origin" });
        const result = await response.json() as { status?: ResultState; mode?: CashfreeEnvironment; orderName?: string; message?: string; error?: string; duplicateCaptureReview?: boolean };
        if (cancelled) return;
        if (!response.ok) {
          setState("error");
          setMessage(result.error || "We couldn't find this checkout. Check your payment status before trying again.");
          return;
        }
        const next = result.status || "processing";
        setState(next);
        if (result.mode === "sandbox" || result.mode === "production") setMode(result.mode);
        setDuplicateCaptureReview(result.duplicateCaptureReview === true);
        if (result.orderName) setOrderName(result.orderName);
        if (result.message) setMessage(result.message);
        if (next === "paid") {
          void cartCoordinator.refresh().catch(() => undefined);
          return;
        }
        if (next === "pending" || next === "processing") {
          timer = setTimeout(check, Math.min(2_500 * (2 ** Math.min(attempts - 1, 3)), 15_000));
        }
      } catch {
        if (cancelled) return;
        setState("processing");
        setMessage("We’ll check your payment again shortly.");
        timer = setTimeout(check, Math.min(2_500 * (2 ** Math.min(attempts - 1, 3)), 15_000));
      }
    }

    void check();
    return () => { cancelled = true; if (timer) clearTimeout(timer); };
  }, [orderId]);

  const heading = state === "paid" ? "Payment complete"
    : state === "failed" ? "Payment not completed"
      : state === "pending" ? "Payment is still pending"
        : state === "error" ? "We could not confirm this checkout"
          : "Checking your payment";
  const copy = state === "paid" ? mode === "sandbox"
    ? `Your test payment was confirmed${orderName ? ` for test order ${orderName}` : ""}.`
    : orderName ? `Your order ${orderName} is confirmed.` : "Your payment was confirmed."
    : state === "failed" ? "The payment did not complete. Your bag is still available."
      : state === "pending" ? "Your payment is still pending. Keep this page open while we check again."
        : state === "error" ? message
          : state === "processing" ? "We’re checking your payment and order. Do not pay again."
            : "We’re verifying your payment.";

  return <section className="cashfree-checkout-card cashfree-result-card" aria-live="polite">
    <div className={`cashfree-result-mark cashfree-result-${state}`} aria-hidden="true">{state === "paid" ? "✓" : state === "failed" ? "!" : "·"}</div>
    <h2>{heading}</h2>
    <p>{copy}</p>
    {state === "paid" && duplicateCaptureReview ? <p className="cashfree-duplicate-review" role="status">We received more than one payment for this checkout and created one order. We’ll review the extra payment. Do not pay again.</p> : null}
    {message && state !== "error" ? <p className="checkout-note">{message}</p> : null}
    {state === "paid" ? <Link className="button button-dark" href="/shop">CONTINUE SHOPPING</Link>
      : state === "failed" || state === "error" ? <Link className="button button-dark" href="/cart">RETURN TO BAG</Link>
        : <p className="checkout-note">This page will continue checking automatically.</p>}
  </section>;
}
