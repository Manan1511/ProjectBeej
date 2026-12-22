# Cashfree production checkout support

## Intent

Enable the existing direct Cashfree checkout to accept live payments and create matching, paid Shopify orders after Cashfree confirms capture. Keep sandbox checkout available for development and do not initiate live payments as part of implementation or verification.

## Approaches

1. Keep Shopify checkout. This avoids implementing live Cashfree reconciliation but conflicts with the already chosen direct Cashfree checkout.
2. Extend the existing direct Cashfree flow with an environment-aware configuration. **Selected**, following the user's earlier choice of direct Cashfree API checkout. Reuse the signed webhook, server-side payment verification, Shopify draft quote, and idempotent order reconciliation.
3. Build a separate production payment pipeline. This duplicates the security-sensitive flow and increases the chance sandbox and production behavior diverge.

## Scope

- Accept `CASHFREE_ENVIRONMENT=sandbox|production`; retain current generic server-only credentials and use `https://sandbox.cashfree.com/pg` or `https://api.cashfree.com/pg` accordingly.
- Initialize the Cashfree web SDK with the matching mode and show checkout copy that clearly distinguishes a test payment from a live charge.
- Keep order creation, exact INR amount checks, payment status checks, and webhook signature checks server-side. A browser callback alone never counts as payment proof.
- Create a Shopify order only after Cashfree reports a paid order and a matching successful INR payment. Sandbox orders remain `test: true` and bypass stock. Production orders use `test: false`, a Cashfree transaction record, and Shopify's `DECREMENT_OBEYING_POLICY` inventory behavior.
- When more than one distinct successful capture matches the same Cashfree order, create one Shopify order for the earliest successful capture and flag the extra payment IDs in the Shopify order tags/note for manual refund through Cashfree. Never silently discard an extra capture or issue an automatic refund.
- Preserve the Shopify source identifier and draft-state compare-and-set recovery to avoid duplicate orders. Do not report success or clear the cart until Shopify confirms or the matching order can be recovered.
- In production, require a deployed production runtime, an HTTPS `SITE_URL`, and a request host matching that canonical site origin. This prevents localhost from opening a live payment whose return cannot access the local session. Sandbox remains usable locally.
- Return retryable failures for signed webhooks that cannot finish reconciliation. Keep failed and pending payments from creating orders or clearing carts.
- If automatic webhook/return retries cannot create the Shopify order, retain the Shopify draft and its Cashfree order ID so the owner can verify the payment in Cashfree and recover the order from Shopify. Document this manual recovery path; a separate payment recovery dashboard is not part of this release.
- Update setup/runbook documentation for live keys, HTTPS domain matching, Cashfree domain/webhook configuration, Shopify `write_orders`, duplicate-capture review, and manual refunds/fulfillment operations.

## Non-goals

- No Cashfree refund API, automatic cancellation/refund, delivery-partner integration, tracking, deployment, Netlify environment changes, or live payment transaction.
- No changes to storefront prices, shipping, or checkout design beyond accurate environment labels and live-payment disclosure.

## Builder calls

- Use the current Shopify product inventory policy after a successful captured payment, rather than bypassing or overriding it.
- Prefer the earliest successful capture as the Shopify transaction when multiple successful captures exist. Mark the order for manual review of additional payment IDs; do not delay the customer's single paid order or attempt automatic refunds.
- Keep the existing `CASHFREE_APP_ID` and `CASHFREE_SECRET_KEY` names; the selected environment controls the endpoint and SDK mode. Never expose either key to the browser or logs.
- Use the canonical deployed `SITE_URL` for production callback URLs and reject host mismatches instead of creating a live payment session that cannot be reconciled to its shopper session.

## Acceptance

- Sandbox behavior remains unchanged and still produces test orders without inventory decrement.
- Production configuration selects the production Cashfree API/SDK and creates a real Shopify order only after authoritative paid verification.
- Production checkout is unavailable on localhost or when HTTPS/canonical-origin configuration is invalid.
- Pending, failed, mismatched, repeated-webhook, and ambiguous Shopify-write cases never cause duplicate orders, false success, or premature cart clearing.
- Multiple successful captures create one Shopify order, preserve the other Cashfree payment IDs for review, and never trigger automatic refunds.
- Typecheck and production build succeed. No live Cashfree payment is attempted.
