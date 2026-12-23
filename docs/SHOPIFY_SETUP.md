# Project Beej Shopify setup

This storefront is a Next.js app. Shopify remains the source of truth for products, prices, variants, inventory, discounts, carts, orders, checkout, and policy text.

## 1. Local preview

1. Use Node.js 22.
2. Run `npm ci`.
3. Copy `.env.example` to `.env.local`.
4. Keep `SHOPIFY_MODE=preview`, then run `npm run dev`.

Preview mode uses the supplied product photography, approved product names and descriptions, and draft prices (₹299 for the flavour jars and ₹149 for Classic Makhana). A visible preview strip marks these values as draft. Purchase buttons stay disabled. The previews are not written to Shopify and cannot place an order.

## 2. Storefront API

Set these server environment variables in `.env.local` and the Netlify site settings. In Netlify, set runtime credentials for both **Builds** and **Functions** so Next.js server routes can use them:

- `SHOPIFY_STORE_DOMAIN=projectbeej-1686bmnd.myshopify.com`
- `SHOPIFY_API_VERSION=2026-10`
- `SHOPIFY_CHECKOUT_HOSTS` (comma-separated exact hostnames only, if Shopify returns a verified custom checkout domain)
- `SHOPIFY_MODE=live`
- `SHOPIFY_STOREFRONT_PUBLIC_TOKEN` to the Headless channel's public Storefront token, or `SHOPIFY_STOREFRONT_PRIVATE_TOKEN` to a real Storefront private access token.

All Storefront requests run on the server. A private Storefront token stays server-only and buyer requests include Shopify's buyer IP header. The Storefront private-token environment variable rejects Admin API tokens; Admin credentials use a separate variable below. Storefront access tokens need access to published products, pages, cart read/write operations, and the storefront settings metafield. If Shopify's API returns no published products, the live storefront shows an empty shop and never substitutes preview products.

Publish the five products to the Headless sales channel in Shopify Admin:

- Peri Peri
- Cheese
- Himalayan Salt & Pepper
- Pudina
- Classic Makhana

Create or assign the `Roasted Makhana` and `Ready to Roast` product types/collections. Confirm final price, variant/pack size, tax, SKU, stock, ingredients, nutrition, allergens, and dispatch data before setting products to available. The supplied plan's price and shipping values are draft defaults; the merchant's Shopify catalog and shipping profile control checkout.

## 3. Shopify-managed storefront content

The app reads live content without a build-time snapshot. Shopify changes normally show on the next request, within the plan's 60-second target.

- Add a Shopify Page with handle `about-us` to override the reference About copy.
- Add the `beej.storefront_settings` shop metafield with JSON content type and grant it Storefront access. Supported fields:

```json
{
  "announcement": "Welcome to snacking that's rooted in nature 🌱",
  "contactEmail": "hello@example.com",
  "whatsappUrl": "https://wa.me/919999999999",
  "instagramUrl": "https://www.instagram.com/example/",
  "featuredHandles": ["pudina", "peri-peri", "cheese"],
  "homeCopy": {
    "heroEyebrow": "Light · Crunchy · Healthy",
    "heroTitleLineOne": "Small seeds.",
    "heroTitleLineTwo": "Big feels.",
    "heroDescription": "Wholesome snacks made from nature’s humblest ingredients, seasoned like they mean it.",
    "heroShopLabel": "Shop now",
    "heroStoryLabel": "Our story",
    "shopEyebrow": "Meet your new favourites",
    "shopHeadingLead": "Pick your",
    "shopHeadingEmphasis": "player",
    "storyEyebrow": "Our story",
    "storyTitleLineOne": "Rooted in nature.",
    "storyTitleHighlight": "Growing",
    "storyTitleTail": " with purpose.",
    "storyDescription": "Project Beej was born from a simple belief: the smallest choices shape the biggest transformations.",
    "storyCta": "Read our story",
    "newsletterEyebrow": "A little good news",
    "newsletterTitleLead": "Be first to the",
    "newsletterTitleEmphasis": "next drop.",
    "newsletterDescription": "New flavours, new snacks and the occasional mascot cameo. No spam."
  },
  "slides": [
    { "image": "/assets/pudina-pop.png", "alt": "Project Beej Pudina makhana" },
    { "image": "https://cdn.shopify.com/s/files/example/hero.jpg", "alt": "Project Beej snack range" }
  ]
}
```

Slide images may use supplied `/assets/` files or HTTPS Shopify CDN images. Up to eight slide entries are read. Pudina is the default first slide when no slide list is set. Confirm the WhatsApp number and social URLs before publishing them.

The homepage copy fields are plain text, not HTML. Each field is trimmed and length-limited by the storefront. Settings and product content are fetched server-side for each request, so edits appear on the next page request without a redeploy.

For each product, create Storefront-accessible `beej.faqs` and `beej.approved_reviews` JSON metafields when content is ready. FAQs use `{ "question": "...", "answer": "..." }` entries. Approved reviews use `{ "author": "...", "rating": 5, "title": "...", "body": "..." }`. Reviews render only from this merchant-managed source; shoppers cannot submit a review. Do not add invented testimonials or unverified nutrition/health claims.

The privacy policy, refund policy, and terms page read Shopify's native policy fields. A visible setup-pending page is shown while the corresponding Shopify policy is empty. Complete and approve each policy in Shopify before launch.

## 4. Shopify Admin integrations

Set `SHOPIFY_ADMIN_CLIENT_ID` and `SHOPIFY_ADMIN_CLIENT_SECRET` from the installed Shopify Dev Dashboard app in `.env.local` and Netlify's server environment. Keep both server-only. The app exchanges them for short-lived Admin API access tokens and refreshes tokens automatically.

Grant this app `read_orders` for paid-order reconciliation, plus `write_customers` for newsletter signup and explicit email marketing consent. Cashfree checkout needs `read_draft_orders`, `write_draft_orders`, and `write_orders`: Shopify drafts hold the server-calculated amount and delivery address, then a verified payment is reconciled to one Shopify order. Sandbox payments create test orders with inventory bypassed. Production payments create real paid orders using Shopify's product inventory policy. Shopify limits standard order access to the most recent 60 days; do not request `read_all_orders` unless older-order reconciliation becomes a confirmed requirement. The tracking webhook handler uses the app client secret to verify webhook signatures; set `SHOPIFY_TRACKING_WEBHOOK_SECRET` only if an explicit override is needed.

Configure `orders/paid` and `refunds/create` webhooks to `https://YOUR_FINAL_DOMAIN/api/webhooks/shopify/tracking`. Newsletter sign-up validates the address and the required, unchecked-by-default consent box, rate-limits requests, upserts the Shopify customer, and records the consent timestamp and single-opt-in level. No signup is reported as successful if Shopify is not configured or rejects the write.

## 5. Payments, checkout, and shipping

Shopify owns the products, prices, inventory, taxes, discounts, and final INR total. Cart checkout and Buy Now use the direct Cashfree checkout flow. Shopify supplies delivery rates by default. Shiprocket supplies the delivery charge when live carrier rates are enabled. The server creates a Shopify draft and a Cashfree payment order, then verifies payment status, capture, currency, and amount before creating a Shopify order. Buy Now always uses a separate one-item cart and leaves the shopper's bag intact.

#### Sandbox setup

1. Publish the products to the Headless sales channel and configure India shipping rates in Shopify. Cashfree checkout requires Shopify to return at least one valid delivery option for the entered PIN code.
2. Set `SHOPIFY_MODE=live` for the environment used to verify against the actual Shopify catalog. Preview mode deliberately disables purchases.
3. In `.env.local` or server-only Netlify environment settings, set `CASHFREE_ENVIRONMENT=sandbox`, `CASHFREE_API_VERSION=2026-01-01`, `CASHFREE_APP_ID`, and `CASHFREE_SECRET_KEY` from the Cashfree **test** credentials. Create an independent `CASHFREE_SESSION_SECRET` with `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`. Never add these values to Git, `.env.example`, `NEXT_PUBLIC_*`, or a browser request.
4. In Cashfree Merchant Dashboard, allowlist the storefront domain and configure the Payment Gateway webhook URL as `https://YOUR_FINAL_DOMAIN/api/webhooks/cashfree` with payment-success notifications enabled. The handler verifies the HMAC signature over the raw body and confirms payment through Cashfree's server API before creating a Shopify test order.
5. Keep the Supabase-backed rate limiter configured for payment order creation. The website uses its existing durable limiter to restrict repeated attempts.

#### Production setup

Production mode is enabled by the server-only `CASHFREE_ENVIRONMENT=production` value and production Cashfree `CASHFREE_APP_ID` / `CASHFREE_SECRET_KEY`. Use Payment Gateway production keys, not Payouts or Secure ID keys. The API client switches to `https://api.cashfree.com/pg` and the browser SDK uses production mode. Sandbox remains `https://sandbox.cashfree.com/pg` with sandbox SDK mode. Keep sandbox keys and mode for local development and previews; never put live credentials in preview or local environment settings.

Production checkout is available only when all of these conditions are true:

- The app runs in its production runtime with `SHOPIFY_MODE=live`.
- `SITE_URL` is the exact canonical HTTPS origin, for example `https://www.example.com` with no path, query, or fragment. The incoming checkout request must use that same HTTPS host. Alternate domains, localhost, preview hosts, and HTTP requests are rejected before a Cashfree order is created.
- The Shopify Admin app has `read_draft_orders`, `write_draft_orders`, `read_orders`, and `write_orders` access. `write_orders` is required to create the real paid Shopify order after Cashfree confirms capture.
- The Cashfree account is activated for Payment Gateway production and the production domain is configured in Cashfree Merchant Dashboard.
- The signed Payment Gateway webhook is registered at `https://YOUR_FINAL_DOMAIN/api/webhooks/cashfree`. Enable the payment success event and confirm the test-webhook action succeeds. The webhook route verifies the signature using the Cashfree Payment Gateway client secret, reads the raw request body, and returns a retryable error if Shopify reconciliation has not completed.

Do not change `CASHFREE_ENVIRONMENT` while payments in the previous environment are still pending. The configured mode selects the Cashfree API used for status checks, so let outstanding attempts reach a terminal state before switching from sandbox to production or back.

Set `CASHFREE_ENVIRONMENT=production`, live Cashfree keys, `CASHFREE_SESSION_SECRET`, `SHOPIFY_MODE=live`, and the exact `SITE_URL` in the production server environment (Netlify **Builds** and **Functions** scopes). Keep all credentials blank in `.env.example` and server-only. Do not initiate a live payment until the merchant has approved a production checkout. The checkout labels live payments clearly, verifies the Cashfree order and captured INR payment server-side, then creates one real Shopify paid order under each product's inventory policy. Additional successful captures are tagged for manual review; this app does not issue refunds.

If a production payment is captured but Shopify is temporarily unavailable, the checkout result page keeps checking and Cashfree's configured webhook policy can retry reconciliation. The signed webhook returns non-2xx while reconciliation is incomplete so Cashfree can retry it. For manual recovery, follow the **Payment recovery** steps in `docs/LAUNCH_AND_SUPPORT_RUNBOOK.md`. Do not ask the customer to pay again while the first attempt is unresolved.

#### Checkout address suggestions

Create a Geoapify project and set its key as `GEOAPIFY_API_KEY` in the server environment. Use `.env.local` locally and the Netlify **Functions** scope for production. [Geoapify project setup](https://www.geoapify.com/get-started-with-maps-api/)

Cashfree checkout sends the text typed in Address line 1 to Geoapify for Indian address suggestions. Selecting a suggestion fills the address, city, state, and PIN where available. The fields remain editable and the customer can enter the address manually if suggestions are unavailable. Verify common delivery addresses in sandbox after configuring the key.

#### Shiprocket live rates

1. Keep `SHIPROCKET_CHECKOUT_RATES=0` until the package measurements are ready. Set `SHIPROCKET_API_EMAIL`, `SHIPROCKET_API_PASSWORD`, and `SHIPROCKET_PICKUP_PINCODE` in the server environment.
2. In Shopify, enter each variant's shipping weight including its retail packaging. The website multiplies each variant weight by its cart quantity and adds the chosen bag's empty weight (bubble wrap and courier poly bag).
3. Set the space each product takes in the bag in the admin panel: **Content studio → Shared → Shipping bag size**. Enter a number per product (a bubble-wrapped jar is 1, a pouch is 3), save the draft, and publish. A blank product is estimated at one unit per started `gramsPerUnit` grams of its Shopify weight, so a new product still quotes without any change here. Set it for anything bulkier than its weight suggests.
4. Set `SHIPROCKET_CHECKOUT_PARCELS` to a JSON object with `gramsPerUnit` and `tiers`. Each tier has `maxUnits`, `emptyGrams` (bubble wrap and poly bag), `lengthCm`, `widthCm`, `heightCm`; use positive whole numbers and unique `maxUnits`. A bag's units are added up, so mixed bags work, and the smallest tier that fits is quoted. Define a tier large enough for a full 10-item bag, because a bag bigger than the largest tier cannot be quoted. The model assumes one parcel per order. Estimates built from the real sizes (jar 6 × 3.5 in, pouch 13 × 8.5 × 4 in) plus bubble wrap, with no outer box. Weigh and measure a packed bundle and adjust:
   ```json
   {"gramsPerUnit":120,"tiers":[{"maxUnits":1,"emptyGrams":30,"lengthCm":17,"widthCm":11,"heightCm":11},{"maxUnits":2,"emptyGrams":45,"lengthCm":17,"widthCm":22,"heightCm":11},{"maxUnits":3,"emptyGrams":75,"lengthCm":34,"widthCm":23,"heightCm":11},{"maxUnits":4,"emptyGrams":95,"lengthCm":34,"widthCm":34,"heightCm":11},{"maxUnits":6,"emptyGrams":130,"lengthCm":34,"widthCm":23,"heightCm":22},{"maxUnits":9,"emptyGrams":190,"lengthCm":34,"widthCm":23,"heightCm":33},{"maxUnits":12,"emptyGrams":250,"lengthCm":34,"widthCm":46,"heightCm":22},{"maxUnits":18,"emptyGrams":350,"lengthCm":34,"widthCm":46,"heightCm":33},{"maxUnits":30,"emptyGrams":560,"lengthCm":34,"widthCm":46,"heightCm":55},{"maxUnits":70,"emptyGrams":1000,"lengthCm":68,"widthCm":46,"heightCm":55}]}
   ```
5. Set `SHIPROCKET_CHECKOUT_RATES=1` in the sandbox checkout environment first. Test Bag and Buy Now, different delivery PINs and box sizes, and compare the results in Shiprocket's rate calculator. Confirm the Shopify test order's shipping line shows the courier and matching charge before enabling production. The customer chooses the delivery partner from a drop-down of every prepaid courier Shiprocket offers for their PIN, cheapest first with the price and delivery days shown. The cheapest courier that delivers within 4 days is preselected (the fastest if none can).
6. In fulfillment, use the courier named on the Shopify order's shipping line and the package measurements used at checkout. The shipping line code is the Shiprocket courier ID. The app quotes shipping and records the selection. Dispatch happens in Shiprocket. Differences in the actual package or courier can change what Shiprocket bills.

Cashfree rechecks the live rate before taking payment. If the quote changes or a rate is unavailable, checkout asks the customer to check delivery again. Shopify still supplies the rates for Shopify-hosted checkout.

Official references: [Cashfree API authentication](https://www.cashfree.com/docs/api-reference/authentication), [Create Order](https://www.cashfree.com/docs/api-reference/payments/latest/orders/create-order), [Get Payments for an Order](https://www.cashfree.com/docs/api-reference/payments/latest/payments/get-payments-for-an-order), [webhook endpoint setup](https://www.cashfree.com/docs/api-reference/webhooks/configure-endpoints), [webhook signatures](https://www.cashfree.com/docs/api-reference/webhooks/payloads-and-signatures), [webhook reliability and retries](https://www.cashfree.com/docs/api-reference/webhooks/reliability-and-operations), and Shopify [`orderCreate`](https://shopify.dev/docs/api/admin-graphql/latest/mutations/orderCreate) / [`DECREMENT_OBEYING_POLICY`](https://shopify.dev/docs/api/admin-graphql/2027-01/enums/OrderCreateInputsInventoryBehavior).

COD is not enabled. Do not turn it on until merchant dispatch and collection workflows are approved. Amazon MCF is not connected in this release; complete seller onboarding, connector/SKU mapping, inventory and tracking checks before changing fulfillment.

## 6. Netlify hosting

- Connect the GitHub repository `Manan1511/ProjectBeej` to a Netlify site and use `main` as the production branch.
- The root `netlify.toml` sets Node.js 22, `npm run build`, and `.next` as the publish directory. Netlify detects Next.js and supplies its managed Next.js runtime; do not add a pinned `@netlify/plugin-nextjs` dependency or a static-export setting.
- Add the server environment variables above in Netlify's site settings with **Builds** and **Functions** scopes. Do not put secret values in `netlify.toml`, Git, `.env.example`, or `NEXT_PUBLIC_*` variables.
- Set `SHOPIFY_MODE=preview` for Deploy Preview and branch-deploy contexts; keep purchases disabled in those contexts. Set `SHOPIFY_MODE=live` in Production only after catalog and checkout are ready. These variables must be available to Functions at runtime, not only to the build.
- Restrict non-production deployments to team login or a site password before sharing a preview URL. Netlify preview URLs are otherwise accessible to anyone who has the link.
- Set `SITE_URL` to the final HTTPS custom domain after it is attached. This enables canonical URLs and the sitemap; without it, the app does not claim an unverified canonical domain.
- Configure the custom domain in Netlify, follow its DNS instructions, and verify HTTPS and the preferred hostname after DNS validation. Netlify provisions TLS for the connected domain.

Netlify runs Next.js server routes as managed functions, so there is no persistent Node server or custom start command in production. The browser serializes cart writes and the server re-reads the cart before mutations. The in-memory keyed lock only coordinates requests handled by the same warm function instance; it is not a distributed lock across Netlify instances. If cart writes must be serialized across separate clients or instances, add and validate a shared lock/queue before making that guarantee.

## 7. Launch checks requiring merchant access

- Replace/rotate any shared credentials and enter the new values through private server settings.
- Publish real products and confirm prices, inventory, taxes, catalog access, product facts and images.
- Add and approve Shopify policies and About page content; confirm business contact email and WhatsApp/social links.
- Verify Cashfree sandbox order creation, payment success/failure, webhook reconciliation, Shopify test order details, final totals, duplicate retries, and the fact that test orders do not decrement inventory. Keep Shopify checkout available as fallback.
- Confirm shipping zones and rates in checkout; test the ₹499 threshold only if the configured Shopify rates actually match it.
- Configure Netlify hosting/domain/HTTPS, then check checkout, SEO, redirects and secret exposure on the deployed host.
- Do not use a live test order without merchant authorization and a plan to prevent unintended dispatch.
