"use client";
import PageSkeleton from "@/components/PageSkeleton";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import DesignPreviewImage from "@/components/DesignPreviewImage";
import ArrowRight from "@/components/icons/ArrowRight";
import PromoCodeField, { usePromoQuote } from "@/components/PromoCodeField";
import { useCart } from "@/lib/cart-context";
import { describeDesign, previewImageFor } from "@/lib/types";
import type { SiteSettings } from "@/lib/catalog";
import { createCheckoutAttempt } from "@/lib/checkout-attempt";
import { productPhotoFallback } from "@/lib/product-variants";

type Fields = {
  email: string;
  name: string;
  phone: string;
  addressLine1: string;
  addressLine2: string;
  city: string;
  region: string;
  postal: string;
  country: string;
  notes: string;
};

type Errors = Partial<Record<keyof Fields, string>>;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function validate(fields: Fields): Errors {
  const e: Errors = {};
  if (!EMAIL_RE.test(fields.email.trim())) e.email = "Enter a valid email address.";
  if (fields.name.trim().length < 2) e.name = "Enter the name for this order.";
  if (fields.addressLine1.trim().length < 3) e.addressLine1 = "Enter a street address.";
  if (!fields.city.trim()) e.city = "Enter a city.";
  if (!fields.region.trim()) e.region = "Enter a state or region.";
  if (!fields.postal.trim()) e.postal = "Enter a postal code.";
  if (fields.country !== "US") e.country = "Online checkout currently supports United States delivery only.";
  if (fields.phone.trim() && !/^[\d\s()+-]{7,}$/.test(fields.phone.trim())) {
    e.phone = "Enter a valid phone number, or leave it blank.";
  }
  return e;
}

export default function CheckoutForm({ settings, paymentsReady, paypalReady, account }: { settings: SiteSettings; paymentsReady: boolean; paypalReady: boolean; account: { email: string; name: string } | null }) {
  const { items, hydrated, subtotal } = useCart();
  const promo = usePromoQuote(subtotal);

  const [fields, setFields] = useState<Fields>({
    email: account?.email ?? "",
    name: account?.name ?? "",
    phone: "",
    addressLine1: "",
    addressLine2: "",
    city: "",
    region: "",
    postal: "",
    country: "US",
    notes: "",
  });
  const [paymentMethod, setPaymentMethod] = useState<"stripe" | "paypal">(paymentsReady ? "stripe" : "paypal");
  const selectedReady = paymentMethod === "stripe" ? paymentsReady : paypalReady;
  const [errors, setErrors] = useState<Errors>({});
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const checkoutAttempt = useRef<string | null>(null);

  const shipping = useMemo(() => {
    if (subtotal <= 0) return 0;
    if (settings.freeShippingThreshold > 0 && subtotal >= settings.freeShippingThreshold) {
      return 0;
    }
    return settings.shippingFlat;
  }, [subtotal, settings]);

  const total = Math.max(0, subtotal - promo.discount) + shipping;

  function set<K extends keyof Fields>(key: K, value: string) {
    setFields((prev) => ({ ...prev, [key]: value }));
    if (errors[key]) {
      setErrors((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
    }
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    if (!selectedReady) {
      setFormError("That payment method is temporarily unavailable. Your cart is saved.");
      return;
    }
    if (items.some((item) => !item.design || !Array.isArray(item.design.front) || !Array.isArray(item.design.back))) {
      setFormError("A design in your cart needs to be edited before checkout. Please return to your cart and review it.");
      return;
    }

    const found = validate(fields);
    setErrors(found);
    if (Object.keys(found).length) {
      const first = document.querySelector<HTMLElement>('[aria-invalid="true"]');
      first?.focus();
      return;
    }

    checkoutAttempt.current ??= createCheckoutAttempt();
    if (!checkoutAttempt.current) {
      setFormError("Secure checkout is unavailable in this browser. Please try an updated browser or contact us.");
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch("/api/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...fields, items, checkoutAttemptId: checkoutAttempt.current, paymentMethod, promoCode: promo.code }),
      });
      const data = (await res.json()) as {
        url?: string;
        reference?: string;
        mode?: string;
        error?: string;
        fieldErrors?: Errors;
      };

      if (!res.ok) {
        checkoutAttempt.current = null;
        if (data.fieldErrors) setErrors(data.fieldErrors);
        setFormError(data.error ?? "We could not start checkout.");
        return;
      }

      if (data.url) {
        window.location.href = data.url;
        return;
      }

      setFormError("We could not start secure card payment. Your cart is still saved. Please try again.");
    } catch {
      setFormError("Network error. Check your connection and try again.");
    } finally {
      setSubmitting(false);
    }
  }

  if (!hydrated) {
    return <PageSkeleton variant="checkout" />;
  }

  if (!items.length) {
    return (
      <div className="wrap section">
        <div className="state">
          <h2 className="h3">There is nothing to check out</h2>
          <p>Add a product to your cart first.</p>
          <Link href="/customize" className="btn">
            Start designing
          </Link>
        </div>
      </div>
    );
  }

  return (
    <form className="wrap section-tight checkout" method="post" action="/api/checkout" onSubmit={onSubmit} noValidate>
      <div className="checkout-main">
        <h1 className="h2">Checkout</h1>
        
        {/* US shipping notice */}
        <div className="banner-note" role="status" style={{ background: "var(--bone)", color: "var(--ink-2)", border: "1px solid var(--line)" }}>
          <strong>US shipping only:</strong> Online checkout currently supports United States delivery. <Link href="/contact" style={{ textDecoration: "underline" }}>Contact us</Link> for international quotes.
        </div>

        {!paymentsReady && !paypalReady ? <p className="banner-note" role="alert">Online checkout is temporarily unavailable. Your items stay saved in your cart. Please check back soon.</p> : null}

        {formError ? (
          <p className="banner-note is-error" role="alert">
            {formError}
          </p>
        ) : null}

        <fieldset className="field-group">
          <legend className="legend">Contact</legend>
          {account ? <p className="hint">Signed in as {account.email}. Your order will appear in <Link href="/account">your account</Link>.</p> : <p className="hint"><Link href="/account">Sign in</Link> to keep your order in your account.</p>}
          <div className="field-grid">
            <TextField
              id="email"
              label="Email"
              type="email"
              autoComplete="email"
              value={fields.email}
              onChange={(v) => set("email", v)}
              error={errors.email}
              readOnly={Boolean(account)}
              required
            />
            <TextField
              id="phone"
              label="Phone (optional)"
              type="tel"
              autoComplete="tel"
              value={fields.phone}
              onChange={(v) => set("phone", v)}
              error={errors.phone}
            />
          </div>
        </fieldset>

        <fieldset className="field-group">
          <legend className="legend">Shipping address</legend>
          <div className="field-grid">
            <div className="span-2">
              <TextField
                id="name"
                label="Full name"
                autoComplete="name"
                value={fields.name}
                onChange={(v) => set("name", v)}
                error={errors.name}
                required
              />
            </div>
            <div className="span-2">
              <TextField
                id="addressLine1"
                label="Street address"
                autoComplete="address-line1"
                value={fields.addressLine1}
                onChange={(v) => set("addressLine1", v)}
                error={errors.addressLine1}
                required
              />
            </div>
            <div className="span-2">
              <TextField
                id="addressLine2"
                label="Apartment, suite (optional)"
                autoComplete="address-line2"
                value={fields.addressLine2}
                onChange={(v) => set("addressLine2", v)}
              />
            </div>
            <TextField
              id="city"
              label="City"
              autoComplete="address-level2"
              value={fields.city}
              onChange={(v) => set("city", v)}
              error={errors.city}
              required
            />
            <TextField
              id="region"
              label="State / Region"
              autoComplete="address-level1"
              value={fields.region}
              onChange={(v) => set("region", v)}
              error={errors.region}
              required
            />
            <TextField
              id="postal"
              label="Postal code"
              autoComplete="postal-code"
              value={fields.postal}
              onChange={(v) => set("postal", v)}
              error={errors.postal}
              required
            />
            <div className="field">
              <label className="label" htmlFor="country">
                Country
              </label>
              <select
                id="country"
                className="select"
                value={fields.country}
                onChange={(e) => set("country", e.target.value)}
                aria-invalid={errors.country ? "true" : undefined}
                aria-describedby={errors.country ? "country-error" : "country-hint"}
              >
                <option value="US">United States</option>
              </select>
              {errors.country ? (
                <span className="error-text" id="country-error">{errors.country}</span>
              ) : (
                <span className="hint" id="country-hint">International rates require a custom quote.</span>
              )}
            </div>
            <div className="field span-2">
              <label className="label" htmlFor="notes">
                Order notes (optional)
              </label>
              <textarea
                id="notes"
                className="textarea"
                rows={3}
                value={fields.notes}
                onChange={(e) => set("notes", e.target.value)}
                placeholder="Delivery instructions, print preferences, or a PO number."
              />
            </div>
          </div>
        </fieldset>
      </div>

      <aside className="checkout-side" aria-label="Order summary">
        <div className="panel panel-pad">
          <h2 className="h3">Order summary</h2>

          <ul className="co-items">
            {items.map((item) => (
              <li key={item.id}>
                <div className="co-thumb">
                  <DesignPreviewImage
                    src={previewImageFor(item)}
                    alt={`${item.productName} in ${item.colorName}`}
                    kind={item.productKind}
                    color={item.colorHex}
                    fallbackSrc={productPhotoFallback(item.productSlug, item.colorSlug, item.colorHex)}
                  />
                </div>
                <div className="grow">
                  <p className="wrap-anywhere co-name">{item.productName}</p>
                  <p className="small muted co-meta">
                    {item.colorName}{item.saleMode === "ready-made" ? "" : ` · ${describeDesign(item.design)}`} ·{" "}
                    {item.lines
                      .filter((l) => l.qty > 0)
                      .map((l) => `${l.label}×${l.qty}`)
                      .join(", ")}
                  </p>
                  {item.designNotes ? <p className="small wrap-anywhere"><strong>Design notes:</strong> {item.designNotes}</p> : null}
                </div>
                <p className="tnum co-price">{money(item.total)}</p>
              </li>
            ))}
          </ul>

          <dl className="summary-list">
            <div>
              <dt>Subtotal</dt>
              <dd className="tnum">{money(subtotal)}</dd>
            </div>
            {promo.discount > 0 ? (
              <div className="summary-discount">
                <dt>Discount{promo.code ? ` (${promo.code})` : ""}</dt>
                <dd className="tnum">&minus;{money(promo.discount)}</dd>
              </div>
            ) : null}
            <div>
              <dt>Shipping</dt>
              <dd className="tnum">{shipping === 0 ? "Free" : money(shipping)}</dd>
            </div>
            <div className="summary-total">
              <dt>Total</dt>
              <dd className="tnum">{money(total)}</dd>
            </div>
          </dl>

          <PromoCodeField quote={promo} />

          <fieldset className="checkout-payment"><legend className="label">Payment method</legend>
            {paymentsReady ? <label className="checkout-payment-option"><input type="radio" name="paymentMethod" checked={paymentMethod === "stripe"} onChange={() => { setPaymentMethod("stripe"); checkoutAttempt.current = null; }} /><span>Credit or debit card (Stripe)</span></label> : null}
            {paypalReady ? <label className="checkout-payment-option"><input type="radio" name="paymentMethod" checked={paymentMethod === "paypal"} onChange={() => { setPaymentMethod("paypal"); checkoutAttempt.current = null; }} /><span>PayPal</span></label> : null}
          </fieldset>
          <button type="submit" className="btn btn-lg btn-block" disabled={submitting || !selectedReady}>
            {submitting ? "Starting checkout…" : !selectedReady ? "Checkout unavailable" : "Continue to payment"}
            {!submitting ? <ArrowRight /> : null}
          </button>

          <p className="hint">
            Review your order before continuing to payment.
          </p>
        </div>
      </aside>
    </form>
  );
}

function TextField({
  id,
  label,
  value,
  onChange,
  error,
  type = "text",
  autoComplete,
  required,
  readOnly,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  error?: string;
  type?: string;
  autoComplete?: string;
  required?: boolean;
  readOnly?: boolean;
}) {
  return (
    <div className="field">
      <label className="label" htmlFor={id}>
        {label}
        {required && (
          <>
            {" "}
            <span className="req" aria-label="required">
              *
            </span>
          </>
        )}
      </label>
      <input
        id={id}
        name={id}
        className="input"
        type={type}
        value={value}
        autoComplete={autoComplete}
        aria-invalid={error ? "true" : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        aria-required={required}
        onChange={(e) => onChange(e.target.value)}
        readOnly={readOnly}
      />
      {error ? (
        <span className="error-text" id={`${id}-error`}>
          {error}
        </span>
      ) : null}
    </div>
  );
}

function money(n: number) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(n);
}
