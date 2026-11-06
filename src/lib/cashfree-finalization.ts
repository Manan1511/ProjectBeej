import "server-only";
import { cashfreeAmountMatches, type CashfreeEnvironment, type CashfreeOrder, type CashfreePayment } from "@/lib/cashfree-core";
import { getCashfreeOrder, getCashfreePayments } from "@/lib/cashfree";
import {
  createCashfreeProductionOrder,
  createCashfreeTestOrder,
  findCashfreeShopifyOrder,
  parseCashfreeDraftState,
  readCashfreeDraftQuote,
  recordCashfreeExtraCaptures,
  updateCashfreeDraftState,
  type CashfreeDraftQuote,
  type CashfreeDraftState,
} from "@/lib/cashfree-shopify";
import { withKeyedLock } from "@/lib/lock";

export type CashfreeFinalizationStatus = "paid" | "pending" | "failed" | "processing";
export type CashfreeFinalizationResult = {
  status: CashfreeFinalizationStatus;
  mode: CashfreeEnvironment;
  orderName?: string;
  duplicateCaptureReview?: boolean;
};

const FINALIZATION_LEASE_MS = 2 * 60 * 1_000;

function number(value: unknown): number {
  return typeof value === "string" || typeof value === "number" ? Number(value) : Number.NaN;
}

function environmentForOrder(order: CashfreeOrder): CashfreeEnvironment | null {
  const taggedEnvironment = order.order_tags?.checkout_environment;
  if (taggedEnvironment === undefined || taggedEnvironment === "sandbox") return "sandbox";
  if (taggedEnvironment === "production") return "production";
  return null;
}

function paymentId(payment: CashfreePayment): string | null {
  const value = String(payment.cf_payment_id).trim();
  return /^\d{1,32}$/.test(value) ? value : null;
}

function captureTimestamp(payment: CashfreePayment): number {
  const completionTime = Date.parse(payment.payment_completion_time || "");
  if (Number.isFinite(completionTime)) return completionTime;
  const paymentTime = Date.parse(payment.payment_time || "");
  return Number.isFinite(paymentTime) ? paymentTime : Number.POSITIVE_INFINITY;
}

function byEarliestCapture(a: CashfreePayment, b: CashfreePayment): number {
  const aTime = captureTimestamp(a);
  const bTime = captureTimestamp(b);
  if (aTime < bTime) return -1;
  if (aTime > bTime) return 1;
  return String(a.cf_payment_id).localeCompare(String(b.cf_payment_id), "en", { numeric: true });
}

function shopifyOrderMatchesPayment(
  shopifyOrder: Awaited<ReturnType<typeof findCashfreeShopifyOrder>>,
  cashfreeOrder: CashfreeOrder,
  mode: CashfreeEnvironment,
): shopifyOrder is NonNullable<Awaited<ReturnType<typeof findCashfreeShopifyOrder>>> {
  return Boolean(shopifyOrder
    && shopifyOrder.test === (mode === "sandbox")
    && shopifyOrder.displayFinancialStatus === "PAID"
    && shopifyOrder.totalPriceSet.presentmentMoney.currencyCode === "INR"
    && cashfreeAmountMatches(number(shopifyOrder.totalPriceSet.presentmentMoney.amount), number(cashfreeOrder.order_amount)));
}

function mergedPaymentIds(current: string[], additional: string[], primaryPaymentId: string): string[] {
  return [...new Set([...current, ...additional])]
    .filter((id) => /^\d{1,32}$/.test(id) && id !== primaryPaymentId)
    .sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
}

async function markDraftPaid(
  draft: CashfreeDraftQuote,
  orderId: string,
  environment: CashfreeEnvironment,
  paymentId: string,
  shopifyOrderId: string,
  extraPaymentIds: string[],
): Promise<void> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const current = await readCashfreeDraftQuote(draft.id);
    if (!current?.state) return;
    const state = parseCashfreeDraftState(current.state.value);
    if (!state || state.orderId !== orderId || state.environment !== environment) return;
    const mergedExtras = mergedPaymentIds(state.extraPaymentIds, extraPaymentIds, paymentId);
    if (state.status === "paid" && state.paymentId === paymentId && state.shopifyOrderId === shopifyOrderId
      && state.extraPaymentIds.length === mergedExtras.length && state.extraPaymentIds.every((id, index) => id === mergedExtras[index])) return;

    const next: CashfreeDraftState = {
      ...state,
      status: "paid",
      environment,
      updatedAt: new Date().toISOString(),
      paymentId,
      extraPaymentIds: mergedExtras,
      shopifyOrderId,
    };
    if (await updateCashfreeDraftState({ draft: current, next })) return;
  }
}

function result(status: CashfreeFinalizationStatus, mode: CashfreeEnvironment, duplicateCaptureReview = false): CashfreeFinalizationResult {
  return { status, mode, duplicateCaptureReview };
}

export async function finalizeCashfreePayment(orderId: string): Promise<CashfreeFinalizationResult> {
  return withKeyedLock(`cashfree-finalize:${orderId}`, async () => {
    const order = await getCashfreeOrder(orderId);
    const mode = environmentForOrder(order);
    if (!mode) return result("processing", "sandbox");
    if (order.order_id !== orderId || order.order_currency !== "INR" || !Number.isFinite(number(order.order_amount))) {
      return result("processing", mode);
    }

    if (["EXPIRED", "TERMINATED", "FAILED"].includes(order.order_status)) return result("failed", mode);
    if (order.order_status !== "PAID") return result("pending", mode);

    const draftId = order.order_tags?.shopify_draft_id;
    if (!draftId?.startsWith("gid://shopify/DraftOrder/")) return result("processing", mode);
    const draft = await readCashfreeDraftQuote(draftId);
    if (!draft || draft.orderId !== orderId || draft.presentmentCurrencyCode !== "INR"
      || !cashfreeAmountMatches(number(draft.totalPriceSet.presentmentMoney.amount), number(order.order_amount))) {
      return result("processing", mode);
    }
    const state = draft.state ? parseCashfreeDraftState(draft.state.value) : null;
    if (!state || state.orderId !== orderId || state.environment !== mode) return result("processing", mode);

    const payments = await getCashfreePayments(orderId);
    const capturedSuccesses = payments.filter((candidate) => candidate.order_id === orderId
      && candidate.payment_status === "SUCCESS" && candidate.is_captured === true);
    if (capturedSuccesses.some((candidate) => !paymentId(candidate))) return result("processing", mode);
    const uniqueCapturedSuccesses = [...new Map(capturedSuccesses.map((candidate) => [paymentId(candidate)!, candidate])).values()];
    const matchingCaptures = uniqueCapturedSuccesses.filter((candidate) => candidate.payment_currency === "INR"
      && candidate.order_currency === "INR"
      && cashfreeAmountMatches(number(candidate.payment_amount), number(order.order_amount)))
      .sort(byEarliestCapture);
    if (!matchingCaptures.length) return result("processing", mode);

    const selectedPayment = state.paymentId
      ? matchingCaptures.find((candidate) => paymentId(candidate) === state.paymentId)
      : matchingCaptures[0];
    if (!selectedPayment) return result("processing", mode, state.extraPaymentIds.length > 0);
    const selectedPaymentId = paymentId(selectedPayment)!;
    const extraPaymentIds = mergedPaymentIds(
      state.extraPaymentIds,
      uniqueCapturedSuccesses.map((candidate) => paymentId(candidate)!).filter((id) => id !== selectedPaymentId),
      selectedPaymentId,
    );
    const duplicateCaptureReview = extraPaymentIds.length > 0;

    const existingOrder = await findCashfreeShopifyOrder(orderId);
    if (existingOrder) {
      if (!shopifyOrderMatchesPayment(existingOrder, order, mode)) return result("processing", mode, duplicateCaptureReview);
      if (duplicateCaptureReview) await recordCashfreeExtraCaptures(existingOrder.id, extraPaymentIds);
      await markDraftPaid(draft, orderId, mode, selectedPaymentId, existingOrder.id, extraPaymentIds);
      return { ...result("paid", mode, duplicateCaptureReview), orderName: existingOrder.name };
    }

    // Never trust a stale paid flag if Shopify no longer has the matching order.
    if (state.status === "paid") return result("processing", mode, duplicateCaptureReview);
    if (state.status === "processing" && Date.now() - Date.parse(state.updatedAt) < FINALIZATION_LEASE_MS) {
      return result("processing", mode, duplicateCaptureReview);
    }

    const claim: CashfreeDraftState = {
      ...state,
      status: "processing",
      environment: mode,
      updatedAt: new Date().toISOString(),
      paymentId: selectedPaymentId,
      extraPaymentIds,
    };
    const claimed = await updateCashfreeDraftState({ draft, next: claim });
    if (!claimed) {
      const racedOrder = await findCashfreeShopifyOrder(orderId);
      if (shopifyOrderMatchesPayment(racedOrder, order, mode)) {
        if (duplicateCaptureReview) await recordCashfreeExtraCaptures(racedOrder.id, extraPaymentIds);
        await markDraftPaid(draft, orderId, mode, selectedPaymentId, racedOrder.id, extraPaymentIds);
        return { ...result("paid", mode, duplicateCaptureReview), orderName: racedOrder.name };
      }
      return result("processing", mode, duplicateCaptureReview);
    }

    try {
      const created = mode === "production"
        ? await createCashfreeProductionOrder(draft, orderId, selectedPaymentId, extraPaymentIds)
        : await createCashfreeTestOrder(draft, orderId, selectedPaymentId, extraPaymentIds);
      await markDraftPaid(draft, orderId, mode, selectedPaymentId, created.id, extraPaymentIds);
      return { ...result("paid", mode, duplicateCaptureReview), orderName: created.name };
    } catch {
      // Shopify may have accepted an order before the network failed. Recover by its unique source identifier.
      const recovered = await findCashfreeShopifyOrder(orderId);
      if (shopifyOrderMatchesPayment(recovered, order, mode)) {
        if (duplicateCaptureReview) await recordCashfreeExtraCaptures(recovered.id, extraPaymentIds);
        await markDraftPaid(draft, orderId, mode, selectedPaymentId, recovered.id, extraPaymentIds);
        return { ...result("paid", mode, duplicateCaptureReview), orderName: recovered.name };
      }
      // Keep the compare-digest claim until its lease expires so retries cannot create a duplicate.
      return result("processing", mode, duplicateCaptureReview);
    }
  });
}
