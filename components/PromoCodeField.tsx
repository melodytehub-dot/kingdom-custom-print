"use client";

import { useCallback, useEffect, useId, useState } from "react";
import { useCart } from "@/lib/cart-context";

export interface PromoQuote {
  /** Code stored for this cart ("" when none). */
  code: string;
  /** Validated discount in dollars, 0 until the code passes validation. */
  discount: number;
  /** Short offer description such as "25% off". */
  label: string;
  /** Why the stored code is not applied, if validation failed. */
  error: string | null;
  /** True while the stored code is being checked. */
  checking: boolean;
  apply: (value: string) => void;
  remove: () => void;
}

/**
 * Validates the cart's saved promo code against the server for the current
 * subtotal. Checkout re-checks the code again before creating the order.
 */
export function usePromoQuote(subtotal: number): PromoQuote {
  const { promoCode, setPromoCode } = useCart();
  const [result, setResult] = useState<{ forCode: string; discount: number; label: string } | null>(null);
  const [failure, setFailure] = useState<{ forCode: string; message: string } | null>(null);
  const [pending, setPending] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!promoCode || subtotal <= 0) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setPending(true);
      fetch("/api/promo/validate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: promoCode, subtotal }),
        signal: controller.signal,
      })
        .then(async (response) => {
          const data = (await response.json().catch(() => ({}))) as {
            ok?: boolean;
            discount?: number;
            label?: string;
            error?: string;
          };
          if (controller.signal.aborted) return;
          if (response.ok && data.ok && typeof data.discount === "number") {
            setResult({ forCode: promoCode, discount: data.discount, label: data.label ?? "" });
            setFailure(null);
          } else {
            setResult(null);
            setFailure({
              forCode: promoCode,
              message: data.error ?? "That discount code isn't valid. Check the code and try again.",
            });
          }
        })
        .catch((error: unknown) => {
          if (controller.signal.aborted || (error instanceof DOMException && error.name === "AbortError")) return;
          setResult(null);
          setFailure({
            forCode: promoCode,
            message: "We couldn't check that discount code. Check your connection and try again.",
          });
        })
        .finally(() => {
          if (!controller.signal.aborted) setPending(false);
        });
    }, 180);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [promoCode, subtotal, attempt]);

  const apply = useCallback(
    (value: string) => {
      const clean = value.trim().replace(/\s+/g, "").toUpperCase().slice(0, 24);
      if (!clean) return;
      if (clean === promoCode) setAttempt((n) => n + 1);
      else setPromoCode(clean);
    },
    [promoCode, setPromoCode]
  );

  const remove = useCallback(() => setPromoCode(""), [setPromoCode]);

  const hasItems = subtotal > 0;
  const current = hasItems && result && result.forCode === promoCode ? result : null;
  const currentFailure =
    hasItems && failure && failure.forCode === promoCode ? failure.message : null;

  return {
    code: promoCode,
    discount: current?.discount ?? 0,
    label: current?.label ?? "",
    error: currentFailure,
    checking: Boolean(promoCode) && hasItems && pending,
    apply,
    remove,
  };
}

export default function PromoCodeField({ quote }: { quote: PromoQuote }) {
  const [draft, setDraft] = useState<string | null>(null);
  const inputId = useId();
  const errorId = `${inputId}-error`;
  const applied = quote.discount > 0 && Boolean(quote.code);
  // Until the shopper edits the field, show whichever code the cart holds
  // (including one just saved by the promo pop-up).
  const input = draft ?? quote.code;

  // The code entry is a plain group, not a <form>: on checkout it sits inside
  // the checkout form, and forms cannot be nested.
  return (
    <div className="promo-code">
      {applied ? (
        <div className="promo-code-applied">
          <p className="promo-code-status" role="status">
            <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path d="M3 8.5 6.5 12 13 4.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <span>
              <strong>{quote.code}</strong> applied — {quote.label}
            </span>
          </p>
          <button
            type="button"
            className="promo-code-remove"
            onClick={() => {
              setDraft(null);
              quote.remove();
            }}
          >
            Remove
          </button>
        </div>
      ) : (
        <div className="promo-code-form">
          <label className="label" htmlFor={inputId}>
            Promo code
          </label>
          <div className="promo-code-row">
            <input
              id={inputId}
              className="input"
              value={input}
              onChange={(event) => setDraft(event.target.value.toUpperCase())}
              onKeyDown={(event) => {
                if (event.key !== "Enter") return;
                event.preventDefault();
                if (!quote.checking && input.trim()) quote.apply(input);
              }}
              placeholder="Enter code"
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              maxLength={24}
              disabled={quote.checking}
              aria-invalid={quote.error ? "true" : undefined}
              aria-describedby={quote.error ? errorId : undefined}
            />
            <button
              type="button"
              className="btn btn-ghost promo-code-apply"
              disabled={quote.checking || !input.trim()}
              onClick={() => quote.apply(input)}
            >
              {quote.checking ? "Checking…" : "Apply"}
            </button>
            {quote.code ? (
              <button
                type="button"
                className="promo-code-remove"
                onClick={() => {
                  setDraft(null);
                  quote.remove();
                }}
              >
                Remove
              </button>
            ) : null}
          </div>
        </div>
      )}
      {quote.error && !quote.checking ? (
        <p className="promo-code-error" id={errorId} role="alert">
          {quote.error}
        </p>
      ) : null}
    </div>
  );
}
