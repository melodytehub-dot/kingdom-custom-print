"use client";
import { useStock } from "@/components/useStock";
import PageSkeleton from "@/components/PageSkeleton";

import { useState } from "react";
import Link from "next/link";
import DesignPreviewImage from "@/components/DesignPreviewImage";
import Trash from "@/components/icons/Trash";
import ArrowRight from "@/components/icons/ArrowRight";
import PromoCodeField, { usePromoQuote } from "@/components/PromoCodeField";
import { CartStorageError, useCart } from "@/lib/cart-context";
import { useToast } from "@/lib/toast-context";
import { describeDesign, previewImageFor, type CartItem } from "@/lib/types";
import { productPhotoFallback } from "@/lib/product-variants";

export default function CartView({
  shippingFlat,
  freeThreshold,
}: {
  shippingFlat: number;
  freeThreshold: number;
}) {
  const { items, hydrated, updateLine, removeItem, addItem, subtotal } = useCart();
  const promo = usePromoQuote(subtotal);
  const { showToast } = useToast();
  const [removing, setRemoving] = useState<string | null>(null);

  const remaining = Math.max(0, freeThreshold - subtotal);
  const qualifies = remaining <= 0 && subtotal > 0;
  const total = Math.max(0, subtotal - promo.discount) + (qualifies ? 0 : shippingFlat);

  const updateCart = (action: () => void) => {
    try {
      action();
      return true;
    } catch (error) {
      if (!(error instanceof CartStorageError)) throw error;
      showToast("We couldn't save your cart changes. Please free up browser storage and try again.", "error");
      return false;
    }
  };

  const handleRemove = (item: CartItem) => {
    if (!updateCart(() => removeItem(item.id))) return;
    setRemoving(item.id);
    let restored = false;
    
    showToast(
      "Item removed from cart",
      "info",
      {
        label: "Undo",
        onClick: () => {
          if (!restored) {
            if (updateCart(() => { addItem(item); })) {
              restored = true;
              setRemoving(null);
              showToast("Item restored to cart", "success", undefined, 3000);
            }
          }
        },
      },
      5000
    );
  };

  if (!hydrated) {
    return <PageSkeleton variant="cart" />;
  }

  if (!items.length) {
    return (
      <div className="wrap section">
        <div className="state">
          <svg className="state-icon" viewBox="0 0 48 48" fill="none" aria-hidden="true">
            <path
              d="M8 14h32l-3 24a4 4 0 0 1-4 3.5H15A4 4 0 0 1 11 38z"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinejoin="round"
            />
            <path d="M17 20v-5a7 7 0 0 1 14 0v5" stroke="currentColor" strokeWidth="2" />
          </svg>
          <h2 className="h3">Your cart is empty</h2>
          <p>
            Explore the shop or create a design to get started.
          </p>
          <div className="state-actions">
            <Link href="/customize" className="btn">
              Start designing
            </Link>
            <Link href="/shop" className="btn btn-ghost">
              Browse shop
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="wrap section-tight cart-layout">
      <section aria-label="Cart items">
        <div className="cart-head">
          <h1 className="h2">Your cart</h1>
          <p className="small muted">
            {items.length} item{items.length === 1 ? "" : "s"} ·{" "}
            {items.reduce((n, i) => n + i.quantity, 0)} unit
            {items.reduce((n, i) => n + i.quantity, 0) === 1 ? "" : "s"}
          </p>
        </div>

        <ul className="cart-list">
          {items.map((item) => (
            <CartRow
              key={item.id}
              item={item}
              busy={removing === item.id}
              onQty={(label, qty) => { updateCart(() => updateLine(item.id, label, qty)); }}
              onRemove={() => handleRemove(item)}
            />
          ))}
        </ul>
      </section>

      <aside className="cart-summary" aria-label="Order summary">
        <div className="panel panel-pad">
          <h2 className="h3">Summary</h2>

          <PromoCodeField quote={promo} />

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
              <dd className="tnum">
                {qualifies ? "Free" : money(shippingFlat)}
              </dd>
            </div>
            <div className="summary-total">
              <dt>Total</dt>
              <dd className="tnum">{money(total)}</dd>
            </div>
          </dl>

          {qualifies ? (
            <p className="ship-note is-free">
              Free shipping applied on orders over {money(freeThreshold)}.
            </p>
          ) : (
            <div className="ship-progress">
              <p className="small">
                Add <strong>{money(remaining)}</strong> more for free shipping.
              </p>
              <div
                className="ship-bar"
                role="progressbar"
                aria-valuenow={Math.round(
                  (Math.min(subtotal, freeThreshold) / Math.max(freeThreshold, 1)) * 100
                )}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label="Progress toward free shipping"
              >
                <span
                  style={{
                    width: `${Math.min(100, (subtotal / Math.max(freeThreshold, 1)) * 100)}%`,
                  }}
                />
              </div>
            </div>
          )}

          <Link href="/checkout" className="btn btn-lg btn-block">
            Checkout
            <ArrowRight />
          </Link>

          <p className="hint">
            Review your items and delivery details before payment.
          </p>

          <Link href="/shop" className="link cart-continue">
            Continue shopping
          </Link>
        </div>
      </aside>
    </div>
  );
}

function CartRow({
  item,
  busy,
  onQty,
  onRemove,
}: {
  item: CartItem;
  busy: boolean;
  onQty: (label: string, qty: number) => void;
  onRemove: () => void;
}) {
  const { stockText } = useStock(item.productId, item.colorSlug);
  const preview = previewImageFor(item);

  return (
    <li className={`cart-row${busy ? " is-busy" : ""}`}>
      <div className="cart-thumb">
        <DesignPreviewImage
          src={preview}
          alt={`${item.productName} in ${item.colorName}${item.saleMode === "ready-made" ? "" : " with your design"}`}
          kind={item.productKind}
          color={item.colorHex}
          fallbackSrc={productPhotoFallback(item.productSlug, item.colorSlug, item.colorHex)}
        />
      </div>

      <div className="cart-info">
        <div className="cart-info-head">
          <div className="grow">
            <h2 className="cart-title wrap-anywhere">
              <Link href={`/product/${item.productSlug}`}>{item.productName}</Link>
            </h2>
            <p className="small muted cart-meta">
              <span
                className="cart-swatch"
                style={{ background: item.colorHex }}
                aria-hidden="true"
              />
              {item.colorName}{item.saleMode === "ready-made" ? "" : ` · ${describeDesign(item.design)}`}
            </p>
            {item.designNotes ? <p className="small wrap-anywhere"><strong>Design notes:</strong> {item.designNotes}</p> : null}
          </div>
          <p className="cart-price tnum">{money(item.total)}</p>
        </div>

        <ul className="cart-sizes">
          {item.lines
            .filter((l) => l.qty > 0)
            .map((l) => (
              <li key={l.label}>
                <span className="cart-size-label">{l.label}<small className="variant-stock">{stockText(l.label, l.qty)}</small></span>
                <span className="size-stepper">
                  <button
                    type="button"
                    onClick={() => onQty(l.label, l.qty - 1)}
                    aria-label={`Decrease ${l.label} quantity`}
                  >
                    &minus;
                  </button>
                  <span className="tnum" aria-label={`${l.label} quantity`}>
                    {l.qty}
                  </span>
                  <button
                    type="button"
                    onClick={() => onQty(l.label, l.qty + 1)}
                    aria-label={`Increase ${l.label} quantity`}
                  >
                    +
                  </button>
                </span>
              </li>
            ))}
        </ul>

        <div className="cart-actions">
          {item.saleMode !== "ready-made" ? <Link href={`/customize/${item.productSlug}?cartItem=${encodeURIComponent(item.id)}`} className="link">Edit design</Link> : <Link href={`/product/${item.productSlug}?color=${encodeURIComponent(item.colorSlug)}`} className="link">View product</Link>}
          <button type="button" className="cart-remove" onClick={onRemove}>
            <Trash />
            Remove
          </button>
        </div>
      </div>
    </li>
  );
}

function money(n: number) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(n);
}
