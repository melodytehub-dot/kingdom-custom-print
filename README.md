# Kingdom Custom Print

Custom print-on-demand storefront for apparel, drinkware and headwear. Customers
pick a blank, design it in the browser (text and artwork, front and back), set a
size run, and check out. Everything is priced from a quantity-break table and
re-priced on the server at checkout.

## Stack

- Next.js 16 (App Router) + React 19 + TypeScript
- Cloudflare Workers with D1 (SQLite) for data, schema in [`db/schema.sqlite.sql`](db/schema.sqlite.sql)
- Cloudflare R2 for uploaded product photos and cutout bridge images
- Stripe Checkout with a signature-verified webhook
- Plain CSS design system (no UI framework)

## Local setup

```bash
npm install
cp .env.example .env.local   # then fill in the values
npm run db:local             # create and seed the local SQLite database
npm run dev
```

The site runs at http://localhost:3000 and the admin at `/admin`.

### Environment variables

| Variable | Required | Purpose |
| --- | --- | --- |
| `ADMIN_PASSWORD` | for `/admin` | Admin sign-in, 12 characters or more |
| `STRIPE_SECRET_KEY` | for card payments | Server-side Stripe API key |
| `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` | for card payments | Stripe.js key |
| `STRIPE_WEBHOOK_SECRET` | for card payments | Verifies `/api/webhook` events |
| `NEXT_PUBLIC_SITE_URL` | recommended | Absolute base URL for Stripe redirects |
| `GOOGLE_CLIENT_ID` | for Google sign-in | Google OAuth web client ID |
| `GOOGLE_CLIENT_SECRET` | for Google sign-in | Google OAuth web client secret |
| `GOOGLE_REDIRECT_URI` | for Google sign-in | Exact authorized callback URL |

Without the Stripe secret key and webhook signing secret, checkout is disabled.
The customer cart stays saved and the API creates no unpaid manual-payment order.

## Scripts

| Command | Does |
| --- | --- |
| `npm run dev` | Development server |
| `npm run build` / `npm start` | Production build and server |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run lint` | ESLint (flat config) |
| `npm run db:local` | Create and seed the local SQLite database |
| `npm run db:local:reset` | Delete and rebuild the local database |
| `npm run db:migrate` | Apply `db/schema.sqlite.sql` to the local database |
| `npm run db:seed` | Load categories, products and site settings |
| `npm run db:reset` | Re-apply the schema and reseed |

### QA scripts

These drive a real Chrome instance against a running dev server.

```bash
node scripts/qa-audit.mjs        # responsive, overflow, a11y and console audit
node scripts/qa-cart-flow.mjs    # design -> cart -> reprice -> checkout
node scripts/qa-shop-layout.mjs  # shop header/tabs/filters, mobile cart order and image fallbacks
QA_ADMIN_PASSWORD=... node scripts/qa-admin-flow.mjs   # admin sign-in
```

`qa-audit.mjs` writes screenshots to `/tmp/qa` for each route and viewport.

The shop page uses a sliding category tab strip (`components/ShopTabs.tsx`) and
a Brand / Style / Sort toolbar (`components/ShopFilters.tsx`) while keeping the
existing `category`, `kind`, `brand`, `sort` and `q` query parameters. Cart and
checkout previews show the saved design proof for the printed side and fall back
to the real product photograph for the chosen colour when no proof is available.

## Pricing

`lib/pricing.ts` is the single source of truth:

```
unitBase = blank price + (sides used x print fee) + quantity-break discount
total    = unitBase x garment count + size surcharges
```

Shipping is flat, waived above the configured threshold. The checkout API
recomputes every amount from the database and ignores prices sent by the client,
so a tampered cart cannot change what is charged.

## Administration

`/admin` uses a single shared password and a random, database-backed httpOnly session cookie
valid for 12 hours, with repeated failed attempts throttled. From there you can
review and update orders, manage products and variants, edit site settings
(shipping rates, production time, contact details) and browse customers.

Pages are built in two places: **Page builder** for new pages with sections,
columns and styled blocks (see [`docs/page-builder.md`](docs/page-builder.md)),
and **Pages** for the older block list.

## Customer accounts

`/account` supports customer registration, password sign-in, and order history
for purchases made while signed in. Sessions are stored server-side in the
database; only a random session token is kept in an httpOnly cookie. Guest
checkout still works, and older guest orders are not exposed to an account
created later with the same email address.

The starter polo is part of the seeded catalog. Confirm its final blank
specification and pricing in the admin catalog before taking live orders.
Automated password recovery and email verification require an email delivery
service and are not configured yet.

To enable Google sign-in, create a Google OAuth web client, authorize
`https://kingdomcustomprint.com/api/account/google/callback` as a redirect URI,
and set all three `GOOGLE_*` variables in the Worker environment. The Google
button stays hidden until client credentials are set.
The brand filters currently cover verified styles in the local catalog; the
VictoryTee designer is a design reference, not a live supplier inventory feed.

## Promo pop-up

`/admin` → Settings → **Promo pop-up** controls a storefront sign-up card. The owner can turn it on or off, upload a banner image (or use the built-in offer banner), edit the heading, description and button labels, choose the code prefix, and set the discount: percentage or fixed amount in USD, optional minimum subtotal (0 allows any purchase), optional end date and a switch for whether sign-ups are open. If no banner image is uploaded, the built-in red banner shows the offer label (for example "25% off"). The pop-up starts switched off until the store enables it.

When a visitor enters their email, the store creates a random one-time code for that offer (for example `WELCOME-K7M3QX`), stores it against their email address and emails it to them through Resend. The code is delivered **only by email** — it is never shown on the pop-up or returned to the browser, and if the email cannot be sent the visitor is asked to try again. Each code keeps the offer terms from when it was issued, works once on any product, and can only be redeemed at checkout using the same email address. Shoppers enter the code in the promo code field in the cart or checkout summary, where the discount is previewed. Paying marks the code used; cancelling an unpaid order leaves it available. A shopper who signs up again while their code is unused receives the same code by email. Subscribers and their code status appear under Settings → **Promo subscribers** with a CSV download.

Registered members (confirmed accounts at `/account`) can be issued a random one-time code (`MEMBER-XXXXXX`) from `/admin` → **Customers → Member discounts**. Pick the member, discount type, value, minimum subtotal and optional expiry date; the code is linked to their account email, emailed to them, and listed with its status (active, used, expired or revoked) with actions to copy or revoke unused codes. Member codes use the same checkout rules and one-time use as pop-up codes.

Existing databases need the new tables and order columns before this version is deployed:

```bash
npx wrangler d1 execute kingdom-custom-print --remote --file=db/migrations/2026-12-20-promo-popup.sql
```

Local development rebuilds the schema with `npm run db:local:reset`. The schema itself is in [`db/schema.sqlite.sql`](db/schema.sqlite.sql).

Registered member codes use the same checkout rules and one-time use as pop-up codes.

The store ships with an original holiday sale banner (`public/promo/promo-banner.webp`) as the default pop-up image. Removing the image falls back to the built-in offer-label banner, and the admin form has a **Use holiday banner** button to restore it.

Promo code emails use the existing `RESEND_API_KEY` / `RESEND_FROM` worker secrets (order receipts use the same sender).

## Deployment

The site runs on Cloudflare Workers with a D1 database and an R2 bucket for
uploaded images. See [`docs/local-development-database.md`](docs/local-development-database.md)
and [`docs/media-storage.md`](docs/media-storage.md) for the schema and bucket
setup. Set `ADMIN_PASSWORD` and the Stripe variables as Worker secrets, then
apply the schema with `npm run db:d1:schema` before the first live order.
**Do not run `db:reset` or `db:d1:seed` on a database that contains customer or
catalog data**; the seed task replaces catalog tables. Seed only a
confirmed-empty database, or add catalog records through the admin workspace.

Point a Stripe webhook at `https://<your-domain>/api/webhook` and subscribe it
to `checkout.session.completed`, `checkout.session.async_payment_succeeded`,
`checkout.session.async_payment_failed`, `checkout.session.expired`, and
`charge.refunded`. Only signed paid events confirm payment, and only a signed
full-refund event changes an order to refunded.

Stripe test-mode checklist:

1. Set test values for `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` in a
   non-production deployment.
2. Register the webhook events above and confirm Stripe reports successful 2xx
   delivery to `/api/webhook`.
3. Place a test-card order and verify it stays pending until the signed paid
   event arrives, then appears as paid in admin with an audit event.
4. Replay the paid event and verify no duplicate order, item, or status change
   is created.
5. Expire or fail an unpaid Checkout Session and verify only the matching
   pending order is cancelled.
6. Issue a partial refund and verify fulfillment state is retained; issue a
   full refund and verify the order is marked refunded once.
7. Confirm failed Checkout Session creation leaves the cart intact and does not
   leave an actionable unpaid order.
8. Repeat once with a signed-in customer and once as a guest, then remove only
   those exact test records. Never use a live card for routine verification.

## Before going live

- Fill in the real contact email, phone and address in admin settings; the
  contact and footer pages render them once set.
- The storefront uses the Kingdom Custom Print logo at `public/brand/kingdom-logo.png`.
- Card checkout requires both `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET`. Missing configuration disables payment and preserves the customer cart; no manual-payment order is created.
- Local admin access uses the generated `ADMIN_PASSWORD` in the git-ignored `.env.local`; configure a separate password in the deployment environment.
- Run `npm run qa-site`, `npm run qa-order-privacy`,
  `npm run qa-checkout-idempotency`, `npm run qa-order-transitions`, and
  `npm run qa-order-payment-replay` before launch. Payment contract tests use
  mock transports and make no real charges.
