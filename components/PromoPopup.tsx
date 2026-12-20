"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { useCart } from "@/lib/cart-context";
import { promoDiscountLabel, type PromoPopupSettings } from "@/lib/promo-types";

const DISMISS_KEY = "kcp.promoPopup.v1";
const DISMISS_DAYS = 7;
const SHOW_DELAY_MS = 1600;
/** Pages where a marketing pop-up would get in the way of the task at hand. */
const SKIP_PREFIXES = [
  "/admin",
  "/customize",
  "/cart",
  "/checkout",
  "/builder-preview",
  "/homepage-preview",
];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function recentlyDismissed(): boolean {
  try {
    const raw = window.localStorage.getItem(DISMISS_KEY);
    if (!raw) return false;
    const at = Number(raw);
    return Number.isFinite(at) && Date.now() - at < DISMISS_DAYS * 86_400_000;
  } catch {
    return false;
  }
}

function rememberDismissed(): void {
  try {
    window.localStorage.setItem(DISMISS_KEY, String(Date.now()));
  } catch {
    // Storage may be blocked; the pop-up simply closes for this visit.
  }
}

/**
 * Storefront promo pop-up, configured in Admin → Settings. Visitors who sign
 * up receive a random one-time discount code by email only; they then enter
 * it in the cart or at checkout.
 */
export default function PromoPopup({ settings }: { settings: PromoPopupSettings }) {
  const pathname = usePathname() ?? "/";
  const { hydrated } = useCart();
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [issued, setIssued] = useState<{ sentTo: string } | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const descId = useId();
  const emailId = useId();

  const available =
    settings.enabled &&
    settings.discountActive &&
    Boolean(settings.codePrefix) &&
    Boolean(settings.heading.trim());
  const skipped = SKIP_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
  const label = promoDiscountLabel(settings);

  // Invite first-time visitors after a short pause instead of on arrival.
  useEffect(() => {
    if (!available || skipped || !hydrated || issued) return;
    if (recentlyDismissed()) return;
    const timer = window.setTimeout(() => setOpen(true), SHOW_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [available, skipped, hydrated, issued, pathname]);

  const dismiss = useCallback(() => {
    rememberDismissed();
    setOpen(false);
  }, []);

  // Scroll lock, Escape to close, focus trap and focus restore while open.
  useEffect(() => {
    if (!open) return;
    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    document.body.classList.add("promo-pop-open");
    const focusTimer = window.setTimeout(() => {
      if (issued) dialogRef.current?.focus({ preventScroll: true });
      else emailRef.current?.focus({ preventScroll: true });
    }, 80);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        dismiss();
        return;
      }
      if (event.key !== "Tab" || !dialogRef.current) return;
      const focusable = Array.from(
        dialogRef.current.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )
      );
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.classList.remove("promo-pop-open");
      window.clearTimeout(focusTimer);
      document.removeEventListener("keydown", onKeyDown);
      if (previouslyFocused && document.contains(previouslyFocused)) {
        previouslyFocused.focus({ preventScroll: true });
      }
    };
  }, [open, issued, dismiss]);

  // Move focus to the confirmation when the sign-up succeeds.
  useEffect(() => {
    if (open && issued) dialogRef.current?.focus({ preventScroll: true });
  }, [open, issued]);

  if (!open) return null;

  async function subscribe(event: React.FormEvent) {
    event.preventDefault();
    if (submitting) return;
    const clean = email.trim();
    if (!EMAIL_RE.test(clean)) {
      setError("Enter a valid email address.");
      emailRef.current?.focus();
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const response = await fetch("/api/promo/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: clean }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
      };
      if (!response.ok || !data.ok) {
        setError(data.error ?? "We couldn't save your sign-up. Please try again.");
        return;
      }
      setIssued({ sentTo: clean });
      rememberDismissed();
    } catch {
      setError("We couldn't save your sign-up. Check your connection and try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="promo-pop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) dismiss();
      }}
    >
      <div
        className="promo-pop-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={!issued && settings.description ? descId : undefined}
        ref={dialogRef}
        tabIndex={-1}
      >
        <div className={`promo-pop-media${settings.image ? "" : " is-plain"}`}>
          {settings.image ? (
            // Uploaded banner images are served as-is from the media endpoint.
            // eslint-disable-next-line @next/next/no-img-element
            <img src={settings.image} alt={settings.imageAlt || settings.heading} />
          ) : (
            <span className="promo-pop-banner-label" aria-hidden="true">
              {label}
            </span>
          )}
          <button type="button" className="promo-pop-close" onClick={dismiss} aria-label="Close offer">
            <svg width="17" height="17" viewBox="0 0 18 18" fill="none" aria-hidden="true">
              <path d="M3.5 3.5l11 11m0-11l-11 11" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" />
            </svg>
          </button>
        </div>

        <div className="promo-pop-body">
          {issued ? (
            <>
              <h2 id={titleId} className="promo-pop-title">
                Check your inbox!
              </h2>
              <p className="promo-pop-desc">
                We emailed your code to <strong>{issued.sentTo}</strong>. Enter it in your cart or
                at checkout to get {label} on your purchase.
              </p>
              <button type="button" className="promo-pop-submit" onClick={dismiss}>
                Continue shopping
              </button>
            </>
          ) : (
            <>
              <h2 id={titleId} className="promo-pop-title">
                {settings.heading}
              </h2>
              {settings.description ? (
                <p id={descId} className="promo-pop-desc">
                  {settings.description}
                </p>
              ) : null}
              <form className="promo-pop-form" onSubmit={subscribe} noValidate>
                <label className="sr-only" htmlFor={emailId}>
                  Email address
                </label>
                <input
                  ref={emailRef}
                  id={emailId}
                  className="promo-pop-input"
                  type="email"
                  name="email"
                  placeholder="Email"
                  autoComplete="email"
                  inputMode="email"
                  value={email}
                  onChange={(event) => {
                    setEmail(event.target.value);
                    if (error) setError(null);
                  }}
                  aria-invalid={error ? "true" : undefined}
                  aria-describedby={error ? `${emailId}-error` : undefined}
                  disabled={submitting}
                />
                {error ? (
                  <p className="promo-pop-error" id={`${emailId}-error`} role="alert">
                    {error}
                  </p>
                ) : null}
                <button type="submit" className="promo-pop-submit" disabled={submitting}>
                  {submitting ? "Signing you up…" : settings.buttonText}
                </button>
              </form>
              <button type="button" className="promo-pop-dismiss" onClick={dismiss}>
                {settings.dismissText}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
