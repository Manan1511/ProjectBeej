# Cashfree Production Checkout Support Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Enable the existing direct Cashfree checkout to take live payments and reconcile each verified payment into one correctly marked Shopify order.

**Architecture:** Keep one checkout and finalization pipeline, selected by a server-only Cashfree environment setting. Cashfree remains authoritative for payment status; Shopify remains authoritative for quote and order records. Production order writes use real-order and inventory semantics, while sandbox behavior stays unchanged.

**Tech Stack:** Next.js 16 App Router, TypeScript, Cashfree Payments API and Web Checkout SDK, Shopify Admin GraphQL, existing signed session cookie and Shopify draft metafields.

**Spec:** `docs/superpowers/specs/2026-11-05-cashfree-production-support-design.md`

## Global Constraints

- Keep Cashfree credentials server-only; preserve `CASHFREE_APP_ID`, `CASHFREE_SECRET_KEY`, `CASHFREE_SESSION_SECRET`, and `CASHFREE_API_VERSION`.
- Support only `CASHFREE_ENVIRONMENT=sandbox|production`; use the corresponding Cashfree API host and browser SDK mode.
- Production checkout requires `NODE_ENV=production`, HTTPS `SITE_URL`, and an exact request-origin match to that canonical origin.
- Never trust the browser callback as payment proof. Verify Cashfree order, INR amount, currency, successful capture, and webhook signature server-side.
- Shopify production orders use `test: false` and `DECREMENT_OBEYING_POLICY`; sandbox orders remain test orders and bypass inventory.
- Create one Shopify order for the earliest matching successful capture; persist and flag additional successful payment IDs for manual refund review. Do not issue automatic refunds.
- Do not report success or clear the cart until the matching Shopify order is confirmed or recovered.
- Do not attempt a live payment, deploy, or update Netlify during implementation.
- Do not add or run tests in this change; use the specified typecheck, lint/build, and diff checks.

## Review Focus

- Production checkout started on localhost or an unrelated host must be rejected before creating a Shopify draft or Cashfree order.
- Mismatched order ID, payment amount, currency, or capture state must not create a paid Shopify order.
- A second webhook or a timed-out Shopify order write must recover the existing order instead of creating another.
- Extra successful captures must remain visible for manual refund review while the customer receives only one Shopify order.
- Pending, failed, and unresolved Shopify writes must not clear the shopper's cart or display false success.

---

### Task 1: Environment-aware Cashfree configuration and API client

**Files:**
- Modify: `src/lib/cashfree-core.ts`
- Modify: `src/lib/cashfree.ts`
- Modify: `src/lib/cashfree-session.ts`

**Interfaces:**
- Produce `CashfreeEnvironment = "sandbox" | "production"` and add `environment` to `CashfreeConfig`.
- Produce a server-only API-base selector that maps sandbox to `https://sandbox.cashfree.com/pg` and production to `https://api.cashfree.com/pg`.
- Keep `getCashfreeConfig(env?)` and `cashfreeCheckoutConfigured(env?)` as the single config gates.

- [ ] **Step 1: Add explicit environment parsing and production prerequisites**

  Accept `sandbox` and `production`, default to sandbox, and reject all other values. Require existing Cashfree and Shopify credentials for both modes. For production, require a production runtime and a valid HTTPS `SITE_URL` before reporting checkout as configured.

- [ ] **Step 2: Route server API calls through the selected host**

  Use the selected config for create-order, get-order, and get-payments calls. Keep request timeouts, idempotency headers, error redaction, and `no-store` behavior.

- [ ] **Step 3: Generalize session configuration errors**

  Remove sandbox-only wording from signed session-cookie failures without changing cookie security, expiry, or signature behavior.

- [ ] **Step 4: Review the resulting diff**

  Confirm secrets remain in server-only modules and no new public environment variables are introduced.

---

### Task 2: Guarded live order creation and retryable webhook flow

**Files:**
- Modify: `src/lib/cashfree-checkout-handler.ts`
- Modify: `src/app/api/payments/cashfree/create-order/route.ts`
- Modify: `src/app/api/payments/cashfree/shipping-options/route.ts`
- Modify: `src/app/api/payments/cashfree/status/route.ts`
- Modify: `src/app/api/webhooks/cashfree/route.ts`

**Interfaces:**
- Produce a request-origin helper that returns the canonical origin for valid production requests and rejects local or mismatched hosts.
- Create-order response includes the validated `mode: CashfreeEnvironment`.
- Status response may include the safe environment and a duplicate-capture review indicator; never include credentials or raw Cashfree payloads.

- [ ] **Step 1: Validate production origin before creating a Shopify draft**

  Require a production runtime, HTTPS `SITE_URL`, and exact origin equality with the incoming request. Resolve this before quote creation so a bad host cannot leave unused drafts or payment sessions. Keep sandbox localhost behavior.

- [ ] **Step 2: Use canonical callbacks and return the active mode**

  Build Cashfree return and notify URLs from the validated canonical origin. Continue using the existing attempt ID as the Cashfree idempotency key and retain timed-out order recovery.

- [ ] **Step 3: Make webhook reconciliation retryable**

  After signature validation and finalization, return a retryable 5xx while the verified payment remains unreconciled. Return success for terminal paid, failed, and pending outcomes; preserve the existing bounded raw-body read and signature check.

- [ ] **Step 4: Preserve cart/session semantics in status handling**

  Clear the cart and checkout session only when finalization confirms a Shopify order. Return safe mode/review fields needed by the result screen.

- [ ] **Step 5: Review route failure paths**

  Confirm invalid origin, disabled configuration, and network/Shopify failures return private no-store responses with actionable public errors and no secret details.

---

### Task 3: Real Shopify orders and duplicate-capture reconciliation

**Files:**
- Modify: `src/lib/cashfree-core.ts`
- Modify: `src/lib/cashfree-shopify.ts`
- Modify: `src/lib/cashfree-finalization.ts`

**Interfaces:**
- Extend `CashfreePayment` to represent payment order ID and capture state returned by Cashfree.
- Extend `CashfreeDraftState` with environment and extra payment IDs requiring manual review.
- Keep `finalizeCashfreePayment(orderId)` idempotent and return the current finalization status plus a safe duplicate-capture indicator.
- Preserve `createCashfreeTestOrder(...)`; add a production order path using the same reconciled draft and payment facts.

- [ ] **Step 1: Persist mode and reconciliation metadata in the Shopify draft state**

  Save the selected environment with the existing awaiting-payment draft state; parse pre-change state without an environment as sandbox for backward compatibility. Replace the sandbox-only draft tag with a shared Cashfree checkout tag plus an environment tag. Keep the existing compare-digest claim and paid-state recovery.

- [ ] **Step 2: Select only authoritative matching captures**

  Require the Cashfree payment to belong to the requested order, be successful and captured, and match the order's INR amount/currency. Select the earliest matching successful capture. Preserve all additional successful payment IDs for review.

- [ ] **Step 3: Build and validate real Shopify orders**

  Reuse existing line, discount, tax, shipping, address, and INR-total reconciliation. Production order and transaction must be `test: false`, the gateway must be Cashfree, financial status must be paid, and inventory behavior must be `DECREMENT_OBEYING_POLICY`. Keep sandbox test flags and `BYPASS` unchanged.

- [ ] **Step 4: Mark extra captures on the Shopify order**

  Add a review tag and preserve additional payment IDs in the order note or order metafield. Apply the same flag if a later webhook discovers an extra capture after the Shopify order already exists. Do not call refund APIs.

- [ ] **Step 5: Close false-success and duplicate-write gaps**

  If the draft state says paid but no matching Shopify order exists, return processing rather than paid. Keep source-identifier recovery and the lease so ambiguous Shopify writes cannot create duplicate orders.

---

### Task 4: Mode-aware checkout and payment result copy

**Files:**
- Modify: `src/app/(storefront)/checkout/page.tsx`
- Modify: `src/app/(storefront)/checkout/result/page.tsx`
- Modify: `src/components/CashfreeCheckout.tsx`
- Modify: `src/components/CashfreeCheckoutResult.tsx`
- Modify: `src/app/globals.css`

**Interfaces:**
- Pass only the safe `CashfreeEnvironment | null` to client components; never pass API credentials.
- Client SDK initialization accepts `sandbox | production` based on the create-order response.
- Result copy distinguishes a sandbox test order from a real order and gives clear wording when an extra capture is flagged.

- [ ] **Step 1: Pass safe mode from server page to checkout UI**

  Extend the checkout page props so labels and live-payment disclosure reflect the server environment. When production mode is configured but unavailable on localhost, show that live checkout is limited to the canonical HTTPS site instead of saying sandbox is unconfigured.

- [ ] **Step 2: Initialize Cashfree with the confirmed server mode**

  Expand the browser SDK type to both supported modes. Verify the API response mode equals the page mode before opening the modal.

- [ ] **Step 3: Replace sandbox-only visible copy**

  Keep a clear sandbox warning in sandbox mode. In production, clearly state that the payment is live and label the action “PAY WITH CASHFREE”.

- [ ] **Step 4: Make result wording environment-aware**

  Remove hardcoded “sandbox payment” and “test order” copy from production results. If one Shopify order was created with extra successful captures, tell the shopper not to pay again and show that the extra charge is under review.

---

### Task 5: Production setup and recovery documentation

**Files:**
- Modify: `docs/SHOPIFY_SETUP.md`
- Modify: `docs/LAUNCH_AND_SUPPORT_RUNBOOK.md`
- Modify: `.env.example`

**Interfaces:**
- Documentation explains the same environment values and production guards implemented in Tasks 1–4.

- [ ] **Step 1: Document sandbox and production configuration**

  Explain `CASHFREE_ENVIRONMENT`, server-only keys, HTTPS `SITE_URL`, exact host matching, Cashfree domain/webhook setup, and required Shopify `write_orders` access. Keep all example secrets empty.

- [ ] **Step 2: Document operational recovery**

  Describe how to verify an unresolved payment in Cashfree, find the retained Shopify draft, retry through the checkout result or signed webhook, and manually reconcile if automation remains unavailable. Describe duplicate-capture review/refund through Cashfree and manual Shopify fulfillment; do not claim refund or delivery APIs are integrated.

- [ ] **Step 3: Run static delivery checks**

  Run `npm run typecheck`, `npm run lint`, `npm run build`, and `git diff --check`. Confirm the diff contains no `.env.local`, `APIKey.csv`, `APIKey-live.csv`, or `.codex-remote-attachments` files. Do not call Cashfree's production API or initiate a payment.

---

## Execution notes

- Work in the current Project Beej checkout; do not create or update a Netlify deployment.
- Keep the current local live credentials unchanged and never print them.
- After implementation and static checks, make one scoped commit for the production support change. Do not push unless asked.
