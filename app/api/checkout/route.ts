import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { createOrder, attachStripeSession, attachPayPalOrder, cancelOrder, CheckoutAttemptConflictError } from "@/lib/orders";
import { InsufficientStockError } from "@/lib/inventory-reservations";
import { paypalConfigured, paypalRequest } from "@/lib/paypal";
import {
  createOrderAccessSession,
  ORDER_ACCESS_COOKIE,
  orderAccessCookieOptions,
} from "@/lib/order-access";
import { siteUrl, stripeClient, paymentsConfigured } from "@/lib/stripe";
import { getProductById } from "@/lib/catalog";
import { quoteProduct } from "@/lib/pricing";
import { FONTS } from "@/lib/fonts";
import { personalizationOf } from "@/lib/design";
import { PromoCodeError } from "@/lib/promo";
import { customerFromRequest, sameOrigin } from "@/lib/customer-auth";
import { limitedJson } from "@/lib/limited-form-data";
import type { CartItem, Design, DesignLayer, GarmentSide, RosterEntry } from "@/lib/types";

export const dynamic = "force-dynamic";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

interface Body {
  paymentMethod?: string;
  checkoutAttemptId?: string;
  email?: string;
  name?: string;
  phone?: string;
  addressLine1?: string;
  addressLine2?: string;
  city?: string;
  region?: string;
  postal?: string;
  country?: string;
  notes?: string;
  promoCode?: string;
  items?: CartItem[];
}

/**
 * Narrow a client-supplied cart item down to the fields we persist, then
 * re-derive every money field from the database.
 *
 * Prices, names, colors and size labels all come from the product record so a
 * tampered request cannot set its own price or print an unavailable color or
 * size. Stop checkout if the cart contains an option that is no longer offered.
 */
type PricedCartItem = CartItem & { sizeSurcharges: Record<string, number> };
class CartUnavailableError extends Error {}
class DesignUnavailableError extends Error {}

async function sanitise(items: CartItem[]): Promise<PricedCartItem[]> {
  if (items.length > 30) throw new CartUnavailableError();

  const priced: PricedCartItem[] = [];
  for (const item of items) {
    if (!item || typeof item.productId !== "number" || typeof item.productName !== "string" || !Array.isArray(item.lines) || !(item.quantity > 0)) throw new CartUnavailableError();
    const product = await getProductById(item.productId);
    if (!product || !product.active) throw new CartUnavailableError();

    const sizeLabels = new Set(product.sizes.map((s) => s.label));
    const lines = item.lines.map((l) => {
      const label = String(l?.label ?? "");
      const qty = Number(l?.qty);
      if (!sizeLabels.has(label) || !Number.isSafeInteger(qty) || qty < 1 || qty > 999) throw new CartUnavailableError();
      return { label, qty };
    });

    const quantity = lines.reduce((n, l) => n + l.qty, 0);
    if (!quantity) throw new CartUnavailableError();

    const matched =
      product.colors.find((c) => c.name.toLowerCase() === String(item.colorName ?? "").trim().toLowerCase());
    if (!matched) throw new CartUnavailableError();

    const design = product.saleMode === "ready-made" ? { front: [], back: [] } : sanitiseDesign(item.design);
    const quote = quoteProduct(product, {
      sides: designSides(design),
      lines,
      personalization: personalizationOf(
        design
      ),
    });

    // Persist only the catalogue colour that was matched above. The client
    // may send presentation values for the preview, but order snapshots must
    // never contain an arbitrary name or hex that is not offered by the blank.
    const colorName = matched.name;
    const colorHex = matched.hex;

    priced.push({
      ...item,
      productName: product.name,
      productSlug: product.slug,
      productKind: product.kind,
      saleMode: product.saleMode,
      colorName,
      colorHex,
      sidesUsed: designSides(design),
      sizeSurcharges: Object.fromEntries(product.sizes.map((size) => [size.label, size.surcharge])),
      unitPrice: quote.unitBase,
      total: quote.total,
      quantity: lines.reduce((n, l) => n + l.qty, 0),
      lines,
      // Never silently discard a proof supplied by the customer.
      previewFront: product.saleMode === "ready-made" ? matched.frontImage ?? null : truncateDataUrl(item.previewFront),
      previewBack: product.saleMode === "ready-made" ? matched.backImage ?? null : truncateDataUrl(item.previewBack),
      design,
      designNotes: product.saleMode === "ready-made" ? "" : String(item.designNotes ?? "").trim().slice(0, 2000),
      roster: product.saleMode === "ready-made" ? [] : sanitiseRoster(item.roster),
    });
  }
  return priced;
}

/** Which sides of a design actually carry artwork, for print-charge purposes. */
function designSides(design: unknown): GarmentSide[] {
  const d = design as { front?: unknown[]; back?: unknown[] } | null | undefined;
  const sides: GarmentSide[] = [];
  if (Array.isArray(d?.front) && d.front.length) sides.push("front");
  if (Array.isArray(d?.back) && d.back.length) sides.push("back");
  return sides;
}

function truncateDataUrl(value: string | null | undefined): string | null {
  if (value == null || value === "") return null;
  if (typeof value !== "string" || !value.startsWith("data:image/") || value.length > 400_000) throw new DesignUnavailableError();
  return value;
}

const FONT_VALUES = new Set(FONTS.map((f) => f.value));
const hexOr = (v: unknown, fallback: string) =>
  /^#[0-9A-Fa-f]{6}$/.test(String(v)) ? String(v) : fallback;

// Some imported templates use translucent RGB colors. Keep those values
// rather than changing the customer's artwork to the default ink color.
function textColorOr(value: unknown, fallback: string): string {
  if (typeof value !== "string") return fallback;
  if (/^#[0-9a-f]{6}$/i.test(value)) return value;
  const rgba = /^rgba\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(0(?:\.\d+)?|1(?:\.0+)?)\s*\)$/i.exec(value);
  return rgba && rgba.slice(1, 4).every(part => Number(part) <= 255) ? value : fallback;
}

function safeArtworkSource(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 600_000) return null;
  if (/^data:image\/(?:png|jpe?g|webp|gif|svg\+xml)(?:;[^,]*)?,/i.test(value)) return value;
  if (!value.includes("..") && /^\/lumise\/(?:cliparts|template-elements|templates)\/(?:[a-z0-9_ -]+\/)*[a-z0-9_. -]+\.(?:svg|png|jpe?g|webp)$/i.test(value)) return value;
  return null;
}

function sanitiseDesign(design: unknown): Design {
  const empty: Design = { front: [], back: [] };
  if (!design || typeof design !== "object") return empty;
  const d = design as Record<string, unknown>;

  const cleanSide = (side: unknown): DesignLayer[] => {
    if (side == null) return [];
    if (!Array.isArray(side)) throw new DesignUnavailableError();
    if (side.length > 30) throw new DesignUnavailableError();
    const out: DesignLayer[] = [];

    for (const raw of side) {
      if (!raw || typeof raw !== "object") throw new DesignUnavailableError();
      const l = raw as Record<string, unknown>;

      const base = {
        id: String(l.id ?? "l").slice(0, 40),
        x: clampNum(l.x, -20, 120, 50),
        y: clampNum(l.y, -20, 120, 50),
        scaleX: clampNum(l.scaleX, 0.05, 8, 1),
        scaleY: clampNum(l.scaleY, 0.05, 8, 1),
        rotation: clampNum(l.rotation, -360, 360, 0),
        opacity: clampNum(l.opacity, 0.1, 1, 1),
        flipH: Boolean(l.flipH),
        flipV: Boolean(l.flipV),
        locked: l.locked ? true : undefined,
        groupId: typeof l.groupId === "string" && l.groupId ? l.groupId.slice(0, 40) : undefined,
        distress: clampNum(l.distress, 0, 3, 0),
      };

      if (l.type === "text") {
        const text = String(l.text ?? "");
        if (text.length > 400) throw new DesignUnavailableError();
        if (!text.trim()) continue;
        out.push({
          ...base,
          type: "text",
          text,
          font: FONT_VALUES.has(String(l.font)) ? String(l.font) : "anton",
          fontSize: clampNum(l.fontSize, 2, 60, 7),
          color: textColorOr(l.color, "#141414"),
          weight: [400, 700, 900].includes(Number(l.weight))
            ? (Number(l.weight) as 400 | 700 | 900)
            : 700,
          italic: Boolean(l.italic),
          uppercase: Boolean(l.uppercase),
          align: ["left", "center", "right"].includes(String(l.align))
            ? (l.align as "left" | "center" | "right")
            : "center",
          letterSpacing: clampNum(l.letterSpacing, -10, 100, 0),
          lineHeight: clampNum(l.lineHeight, 0.7, 3, 1.05),
          strokeColor: textColorOr(l.strokeColor, "#FFFFFF"),
          strokeWidth: clampNum(l.strokeWidth, 0, 30, 0),
          arc: clampNum(l.arc, -100, 100, 0),
          role:
            l.role === "name" || l.role === "number" || l.role === "subtitle"
              ? l.role
              : undefined,
        });
        continue;
      }

      if (l.type === "image") {
        const src = safeArtworkSource(l.src);
        if (!src) throw new DesignUnavailableError();
        const origSrc = l.origSrc == null ? undefined : safeArtworkSource(l.origSrc);
        if (l.origSrc != null && !origSrc) throw new DesignUnavailableError();
        const rawFx = l.fx && typeof l.fx === "object" ? l.fx as Record<string, unknown> : null;
        if (rawFx && Array.isArray(rawFx.recolors) && rawFx.recolors.length > 30) throw new DesignUnavailableError();
        const fx = rawFx ? {
          filter: rawFx.filter === "single" ? "single" as const : "normal" as const,
          inkColor: hexOr(rawFx.inkColor, "#141414"),
          removeBg: Boolean(rawFx.removeBg),
          crop: Boolean(rawFx.crop),
          superRes: Boolean(rawFx.superRes),
          recolors: Array.isArray(rawFx.recolors) ? rawFx.recolors.slice(0, 30).flatMap((entry: unknown) => {
            if (!entry || typeof entry !== "object") return [];
            const color = entry as Record<string, unknown>;
            return /^#[0-9a-f]{6}$/i.test(String(color.from)) && /^#[0-9a-f]{6}$/i.test(String(color.to))
              ? [{ from: String(color.from), to: String(color.to) }] : [];
          }) : [],
        } : undefined;
        out.push({
          ...base,
          type: "image",
          src,
          origSrc: origSrc ?? undefined,
          fx,
          name: String(l.name ?? "artwork").slice(0, 120),
          aspect: clampNum(l.aspect, 0.05, 20, 1),
        });
        continue;
      }
      throw new DesignUnavailableError();
    }

    return out;
  };

  return { front: cleanSide(d.front), back: cleanSide(d.back) };
}

function sanitiseRoster(roster: unknown): RosterEntry[] | undefined {
  if (!Array.isArray(roster) || !roster.length) return undefined;
  if (roster.length > 300) throw new DesignUnavailableError();
  return roster.map((raw, i) => {
    const r = (raw ?? {}) as Record<string, unknown>;
    return {
      id: String(r.id ?? `r-${i}`).slice(0, 40),
      name: String(r.name ?? "").slice(0, 40),
      number: String(r.number ?? "").slice(0, 12),
      subtitle: String(r.subtitle ?? "").slice(0, 40) || undefined,
      size: String(r.size ?? "").slice(0, 20) || undefined,
    };
  });
}

function clampNum(v: unknown, min: number, max: number, fallback: number): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

export async function POST(req: Request) {
  if (!sameOrigin(req)) return NextResponse.json({ error: "Invalid request origin." }, { status: 403 });
  let body: Body;
  try {
    body = (await limitedJson(req, 8 * 1024 * 1024)) as Body;
  } catch (error) {
    if (error instanceof RangeError) return NextResponse.json({ error: "Your cart is too large to submit. Please split it into smaller orders or contact us for help." }, { status: 413 });
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  const paypal = body.paymentMethod === "paypal";
  if (!(paypal ? await paypalConfigured() : await paymentsConfigured())) {
    return NextResponse.json(
      { error: "That payment method is temporarily unavailable. Your design is saved in your cart; please try again later." },
      { status: 503 }
    );
  }
  const stripe = paypal ? null : await stripeClient();
  if (!paypal && !stripe) return NextResponse.json({ error: "Card checkout is temporarily unavailable." }, { status: 503 });

  const email = String(body.email ?? "").trim().toLowerCase();
  const checkoutAttemptId = /^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(String(body.checkoutAttemptId ?? ""))
    ? String(body.checkoutAttemptId)
    : randomUUID();
  const account = await customerFromRequest(req);
  if (account && email !== account.email) {
    return NextResponse.json({ error: "Use the email on your account or sign out before checking out." }, { status: 422 });
  }
  const name = String(body.name ?? "").trim();
  const addressLine1 = String(body.addressLine1 ?? "").trim();

  const fieldErrors: Record<string, string> = {};
  if (!EMAIL_RE.test(email)) fieldErrors.email = "Enter a valid email address.";
  if (name.length < 2) fieldErrors.name = "Enter the name for the order.";
  if (addressLine1.length < 3) fieldErrors.addressLine1 = "Enter a street address.";
  if (!String(body.city ?? "").trim()) fieldErrors.city = "Enter a city.";
  if (!String(body.postal ?? "").trim()) fieldErrors.postal = "Enter a postal code.";
  if (String(body.country ?? "US").toUpperCase() !== "US") {
    fieldErrors.country = "Online checkout currently supports United States delivery only.";
  }

  if (Object.keys(fieldErrors).length) {
    return NextResponse.json({ error: "Check the highlighted fields.", fieldErrors }, { status: 422 });
  }

  let items: PricedCartItem[];
  try {
    items = await sanitise(Array.isArray(body.items) ? body.items : []);
  } catch (error) {
    if (error instanceof CartUnavailableError) return NextResponse.json({ error: "Some cart options are no longer available. Please review your cart before checking out." }, { status: 422 });
    if (error instanceof DesignUnavailableError) return NextResponse.json({ error: "We couldn't prepare all of your artwork. Please review your design or contact us for help." }, { status: 422 });
    return NextResponse.json(
      { error: "We could not load the catalog to price your cart. Please try again." },
      { status: 503 }
    );
  }
  if (!items.length) {
    return NextResponse.json(
      { error: "Your cart is empty, or those items are no longer available." },
      { status: 400 }
    );
  }

  if (items.reduce((count, item) => count + item.lines.length, 0) > 100) {
    return NextResponse.json({ error: "Please split this size run into smaller orders, or contact us for a bulk order." }, { status: 422 });
  }

  let createdReference: string | null = null;
  let createdOrderWasNew = false;
  let stripeSessionId: string | null = null;
  try {
    const order = await createOrder({
      checkoutAttemptId,
      accountId: account?.id ?? null,
      email,
      name,
      phone: String(body.phone ?? "").trim().slice(0, 40),
      addressLine1,
      addressLine2: String(body.addressLine2 ?? "").trim().slice(0, 120),
      city: String(body.city).trim().slice(0, 80),
      region: String(body.region ?? "").trim().slice(0, 80),
      postal: String(body.postal).trim().slice(0, 20),
      country: String(body.country ?? "US").trim().slice(0, 2).toUpperCase() || "US",
      notes: String(body.notes ?? "").trim().slice(0, 2000),
      promoCode: String(body.promoCode ?? "").trim().slice(0, 40),
      items,
    });
    createdReference = order.reference;
    createdOrderWasNew = !order.reused;

    const base = siteUrl();
    if (paypal) {
      const result = await paypalRequest<{ id?: string; links?: { rel: string; href: string }[] }>("/v2/checkout/orders", {
        method: "POST", requestId: `c-${checkoutAttemptId.replaceAll("-", "")}`,
        body: JSON.stringify({ intent: "CAPTURE", purchase_units: [{ custom_id: order.reference, amount: { currency_code: "USD", value: order.total.toFixed(2) } }], payment_source: { paypal: { experience_context: { return_url: `${base}/api/paypal/return`, cancel_url: `${base}/cart?cancelled=1`, user_action: "PAY_NOW", shipping_preference: "NO_SHIPPING" } } } }),
      });
      const approval = result.links?.find((link) => link.rel === "payer-action" || link.rel === "approve")?.href;
      if (!result.id || !approval || !/^https:\/\/(www\.)?paypal\.com\//i.test(approval)) throw new Error("Invalid PayPal approval response.");
      await attachPayPalOrder(order.reference, result.id);
      const accessToken = await createOrderAccessSession(order.reference);
      const response = NextResponse.json({ url: approval, reference: order.reference });
      if (accessToken) response.cookies.set(ORDER_ACCESS_COOKIE, accessToken, orderAccessCookieOptions());
      return response;
    }
    if (!stripe) throw new Error("Stripe is unavailable.");
    // The order total already includes the promo discount. Apply the same
    // amount as a one-time coupon so Stripe charges exactly order.total.
    const discounts =
      order.discount > 0
        ? [
            {
              coupon: (
                await stripe.coupons.create(
                  {
                    amount_off: Math.round(order.discount * 100),
                    currency: "usd",
                    duration: "once",
                    name: order.discountCode ? `Discount ${order.discountCode}` : "Order discount",
                  },
                  { idempotencyKey: `promo-${checkoutAttemptId}` }
                )
              ).id,
            },
          ]
        : undefined;
    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      payment_method_types: ["card"],
      customer_email: email,
      client_reference_id: order.reference,
      metadata: { orderReference: order.reference },
      ...(discounts ? { discounts } : {}),
      line_items: items.flatMap((i) => i.lines.map((line) => ({
        quantity: line.qty,
        price_data: {
          currency: "usd",
          unit_amount: Math.round((i.unitPrice + (i.sizeSurcharges[line.label] ?? 0)) * 100),
          product_data: {
            name: `${i.productName} (${line.label})${i.colorName ? ` - ${i.colorName}` : ""}`,
            description: buildDescription(i),
            metadata: { productSlug: i.productSlug },
          },
        },
      }))),
      shipping_options: [
        {
          shipping_rate_data: {
            type: "fixed_amount",
            display_name: "Standard shipping",
            fixed_amount: {
              amount: Math.round(order.shipping * 100),
              currency: "usd",
            },
            delivery_estimate: {
              minimum: { unit: "business_day", value: 3 },
              maximum: { unit: "business_day", value: 7 },
            },
          },
        },
      ],
      success_url: `${base}/order/success?ref=${encodeURIComponent(order.reference)}`,
      cancel_url: `${base}/cart?cancelled=1`,
    }, { idempotencyKey: `checkout-${checkoutAttemptId}` });
    stripeSessionId = session.id;

    if (!session.url) {
      throw new Error("Stripe Checkout returned no redirect URL.");
    }

    await attachStripeSession(order.reference, session.id);
    const accessToken = await createOrderAccessSession(order.reference);
    const response = NextResponse.json({ url: session.url, reference: order.reference });
    if (accessToken) {
      response.cookies.set(ORDER_ACCESS_COOKIE, accessToken, orderAccessCookieOptions());
    }
    return response;
  } catch (err) {
    if (err instanceof PromoCodeError) return NextResponse.json({ error: err.message }, { status: 422 });
    if (err instanceof CheckoutAttemptConflictError) return NextResponse.json({ error: "Your checkout details have changed. Please try again to start a new checkout." }, { status: 409 });
    if (err instanceof InsufficientStockError) return NextResponse.json({ error: err.message }, { status: 409 });
    console.error("checkout error:", err);
    let safeToCancel = !stripeSessionId;
    if (stripeSessionId && stripe) {
      try {
        await stripe.checkout.sessions.expire(stripeSessionId);
        safeToCancel = true;
      } catch (expireError) {
        console.error("checkout session cleanup error:", expireError);
      }
    }
    if (createdReference && createdOrderWasNew && safeToCancel) {
      try {
        await cancelOrder(createdReference, {
          actor: "system",
          note: "Checkout setup failed before the customer could complete payment.",
          providerClosed: Boolean(stripeSessionId),
          stripeSessionId: stripeSessionId ?? undefined,
        });
      } catch (cleanupError) {
        console.error("checkout order cleanup error:", cleanupError);
      }
    }
    return NextResponse.json(
      { error: "We could not start checkout. Please try again." },
      { status: 500 }
    );
  }
}

function buildDescription(item: CartItem): string {
  const sizes = item.lines
    .filter((l) => l.qty > 0)
    .map((l) => `${l.label} ×${l.qty}`)
    .join(", ");
  const sides = item.sidesUsed?.length
    ? item.sidesUsed.map((s) => (s === "front" ? "Front" : "Back")).join(" + ")
    : "Blank";
  const parts = [sizes, item.saleMode === "ready-made" ? "" : `Print: ${sides}`].filter(Boolean);
  return parts.join(" · ").slice(0, 500);
}
