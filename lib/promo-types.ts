/**
 * Promo pop-up offer types and validation shared by the admin API, the
 * storefront pop-up, member discounts and checkout.
 *
 * Kept free of server imports so client components can use the same types
 * and labels.
 */

export type PromoDiscountType = "percent" | "fixed";

export type PromoCodeSource = "popup" | "member";

export type PromoCodeStatus = "active" | "used" | "expired" | "revoked" | "none";

export interface PromoPopupSettings {
  /** Whether the storefront shows the sign-up pop-up. */
  enabled: boolean;
  /** Whether visitors can sign up for a new offer code. */
  discountActive: boolean;
  /** Uploaded banner image URL, or empty to show the built-in offer banner. */
  image: string;
  imageAlt: string;
  heading: string;
  description: string;
  buttonText: string;
  dismissText: string;
  /** Each sign-up receives a random code starting with this prefix. */
  codePrefix: string;
  discountType: PromoDiscountType;
  discountValue: number;
  /** Minimum merchandise subtotal; 0 means any purchase. */
  minSubtotal: number;
  /** Inclusive last valid day (UTC, YYYY-MM-DD), or empty for no expiry. */
  expiresAt: string;
}

/** The amount and validity terms attached to a promo code. */
export interface PromoOffer {
  discountType: PromoDiscountType;
  discountValue: number;
  minSubtotal: number;
  expiresAt: string;
}

/** One row of the promo pop-up sign-up list. */
export interface PromoSubscriber {
  email: string;
  createdAt: string;
  code: string | null;
  offer: string;
  status: PromoCodeStatus;
  expiresAt: string;
}

/** A discount code issued by the store (pop-up sign-up or admin gift). */
export interface AdminPromoCode {
  code: string;
  source: PromoCodeSource;
  email: string;
  memberName: string;
  offer: string;
  discountType: PromoDiscountType;
  discountValue: number;
  minSubtotal: number;
  expiresAt: string;
  status: PromoCodeStatus;
  createdAt: string;
  usedAt: string | null;
  usedOrderReference: string | null;
  revokedAt: string | null;
}

/** A registered customer account that an admin can issue a discount to. */
export interface RegisteredMember {
  id: number;
  email: string;
  name: string;
  createdAt: string;
}

export const DEFAULT_PROMO_POPUP: PromoPopupSettings = {
  enabled: false,
  discountActive: true,
  image: "/promo/promo-banner.webp",
  imageAlt: "Holiday sale banner with a red gift tag reading 25% off",
  heading: "UNLOCK 25% OFF",
  description:
    "Sign up to receive 25% off your next purchase and exclusive access to our best offers.",
  buttonText: "SIGN ME UP!",
  dismissText: "NO, THANKS",
  codePrefix: "WELCOME",
  discountType: "percent",
  discountValue: 25,
  minSubtotal: 0,
  expiresAt: "",
};

export const PROMO_PREFIX_RE = /^[A-Z0-9]{2,10}$/;

/** Only images uploaded through the admin media endpoint are accepted. */
export const PROMO_IMAGE_RE =
  /^\/api\/product-media\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Built-in artwork that ships with the site. */
export const PROMO_STATIC_IMAGES = ["/promo/promo-banner.webp"] as const;

export function isStaticPromoImage(value: string): boolean {
  return (PROMO_STATIC_IMAGES as readonly string[]).includes(value);
}

export function isPromoImage(value: string): boolean {
  return isStaticPromoImage(value) || PROMO_IMAGE_RE.test(value);
}

export function normalizePromoCode(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.trim().replace(/\s+/g, "").toUpperCase().slice(0, 24);
}

export function normalizePromoPrefix(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.trim().toUpperCase().slice(0, 10);
}

function validPromoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/**
 * Validates the discount amount and terms shared by the pop-up offer and
 * admin-issued member discounts. Returns null when a field is out of range.
 */
export function parsePromoOffer(input: Record<string, unknown>): PromoOffer | null {
  if (input.discountType !== "percent" && input.discountType !== "fixed") return null;
  const discountType: PromoDiscountType = input.discountType;
  const rawValue = Number(input.discountValue);
  if (!Number.isFinite(rawValue)) return null;
  const discountValue = Math.round(rawValue * 100) / 100;
  if (discountType === "percent" && (discountValue < 1 || discountValue > 100)) return null;
  if (discountType === "fixed" && (discountValue < 0.01 || discountValue > 100000)) return null;

  const rawMin = input.minSubtotal === undefined ? 0 : Number(input.minSubtotal);
  if (!Number.isFinite(rawMin) || rawMin < 0 || rawMin > 1000000) return null;
  const minSubtotal = Math.round(rawMin * 100) / 100;

  const rawExpiry = input.expiresAt === undefined || input.expiresAt === null ? "" : input.expiresAt;
  if (typeof rawExpiry !== "string") return null;
  if (rawExpiry !== "" && !validPromoDate(rawExpiry)) return null;

  return { discountType, discountValue, minSubtotal, expiresAt: rawExpiry };
}

/**
 * Strict parser used when settings are saved and when stored JSON is read.
 * Returns null when any field is missing or out of range. Stored settings
 * without `codePrefix` fall back to the default prefix.
 */
export function parsePromoPopup(value: unknown): PromoPopupSettings | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const input = value as Record<string, unknown>;
  const text = (key: string, max: number): string | null =>
    typeof input[key] === "string" && input[key].length <= max ? (input[key] as string) : null;

  if (typeof input.enabled !== "boolean" || typeof input.discountActive !== "boolean") return null;

  const image = input.image === undefined ? "" : input.image;
  if (typeof image !== "string" || (image !== "" && !isPromoImage(image))) return null;

  const imageAlt = text("imageAlt", 160);
  const heading = text("heading", 100);
  const description = text("description", 350);
  const buttonText = text("buttonText", 40);
  const dismissText = text("dismissText", 40);
  if ([imageAlt, heading, description, buttonText, dismissText].some((part) => part === null)) {
    return null;
  }

  const rawPrefix = input.codePrefix === undefined ? DEFAULT_PROMO_POPUP.codePrefix : input.codePrefix;
  const codePrefix = typeof rawPrefix === "string" ? rawPrefix.trim().toUpperCase() : "";
  if (!PROMO_PREFIX_RE.test(codePrefix)) return null;

  const offer = parsePromoOffer(input);
  if (!offer) return null;

  return {
    enabled: input.enabled,
    discountActive: input.discountActive,
    image,
    imageAlt: imageAlt as string,
    heading: heading as string,
    description: description as string,
    buttonText: buttonText as string,
    dismissText: dismissText as string,
    codePrefix,
    ...offer,
  };
}

/** Expiry dates are inclusive UTC days. */
export function isPromoExpired(expiresAt: string | null | undefined, now = new Date()): boolean {
  return Boolean(expiresAt) && now.toISOString().slice(0, 10) > String(expiresAt);
}

/** Status shown in admin lists. */
export function promoCodeStatus(
  code: { usedAt?: string | null; revokedAt?: string | null; expiresAt?: string | null },
  now = new Date()
): PromoCodeStatus {
  if (code.usedAt) return "used";
  if (code.revokedAt) return "revoked";
  if (isPromoExpired(code.expiresAt, now)) return "expired";
  return "active";
}

export function promoCodeStatusLabel(status: PromoCodeStatus): string {
  return {
    active: "Active",
    used: "Used",
    expired: "Expired",
    revoked: "Revoked",
    none: "No code yet",
  }[status];
}

export function promoDiscountLabel(
  promo: Pick<PromoPopupSettings, "discountType" | "discountValue">
): string {
  const value =
    promo.discountType === "fixed"
      ? `$${promo.discountValue.toFixed(2).replace(/\.00$/, "")}`
      : `${promo.discountValue}%`;
  return `${value} off`;
}

/** Discount in dollars for a merchandise subtotal, rounded to cents. */
export function computePromoDiscount(
  promo: Pick<PromoPopupSettings, "discountType" | "discountValue">,
  subtotal: number
): number {
  if (!Number.isFinite(subtotal) || subtotal <= 0) return 0;
  const raw =
    promo.discountType === "percent"
      ? (subtotal * promo.discountValue) / 100
      : promo.discountValue;
  return Math.round(Math.min(subtotal, Math.max(0, raw)) * 100) / 100;
}
