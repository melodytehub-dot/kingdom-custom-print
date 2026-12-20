import { sql, num } from "./db";
import { getSettings } from "./catalog";
import { formatUSD } from "./pricing";
import { sendEmail } from "./email";
import { publicSiteUrl } from "./site-url";
import {
  computePromoDiscount,
  isPromoExpired,
  normalizePromoCode,
  parsePromoOffer,
  promoCodeStatus,
  promoDiscountLabel,
  type AdminPromoCode,
  type PromoCodeSource,
  type PromoCodeStatus,
  type PromoDiscountType,
  type PromoOffer,
  type PromoSubscriber,
  type RegisteredMember,
} from "./promo-types";

export type PromoValidation =
  | { ok: true; code: string; discount: number; label: string }
  | { ok: false; error: string };

/**
 * The sign-up result deliberately never carries the code: it is delivered
 * only to the shopper's inbox.
 */
export type PromoSubscribeResult = { ok: true } | { ok: false; error: string };

/** Thrown when a customer-supplied discount code cannot be applied. */
export class PromoCodeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PromoCodeError";
  }
}

const INVALID_CODE = "That discount code isn't valid. Check the code and try again.";
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const CODE_RANDOM_LENGTH = 6;

interface PromoCodeDbRow {
  code: string;
  source: PromoCodeSource;
  email: string;
  account_id: number | null;
  discount_type: PromoDiscountType;
  discount_value: number;
  min_subtotal: number;
  expires_at: string | null;
  created_at: string;
  created_by: string;
  used_at: string | null;
  used_order_reference: string | null;
  revoked_at: string | null;
  member_name?: string | null;
}

function offerFromRow(row: Pick<PromoCodeDbRow, "discount_type" | "discount_value" | "min_subtotal" | "expires_at">): PromoOffer {
  return {
    discountType: row.discount_type,
    discountValue: num(row.discount_value),
    minSubtotal: num(row.min_subtotal),
    expiresAt: row.expires_at ?? "",
  };
}

function toAdminPromoCode(row: PromoCodeDbRow): AdminPromoCode {
  const offer = offerFromRow(row);
  return {
    code: row.code,
    source: row.source,
    email: row.email,
    memberName: row.member_name ?? "",
    offer: promoDiscountLabel(offer),
    discountType: offer.discountType,
    discountValue: offer.discountValue,
    minSubtotal: offer.minSubtotal,
    expiresAt: offer.expiresAt,
    status: promoCodeStatus({ usedAt: row.used_at, revokedAt: row.revoked_at, expiresAt: row.expires_at }),
    createdAt: row.created_at,
    usedAt: row.used_at ?? null,
    usedOrderReference: row.used_order_reference ?? null,
    revokedAt: row.revoked_at ?? null,
  };
}

/** Random, easy-to-read code (avoids 0/O and 1/I) such as WELCOME-K7M3QX. */
export function generatePromoCode(prefix: string): string {
  const bytes = new Uint8Array(CODE_RANDOM_LENGTH);
  crypto.getRandomValues(bytes);
  const suffix = Array.from(bytes, (byte) => CODE_ALPHABET[byte % CODE_ALPHABET.length]).join("");
  return `${prefix}-${suffix}`;
}

async function insertPromoCode(options: {
  prefix: string;
  source: PromoCodeSource;
  email: string;
  accountId: number | null;
  offer: PromoOffer;
  createdBy: string;
}): Promise<string> {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const code = generatePromoCode(options.prefix);
    try {
      await sql`
        INSERT INTO promo_codes (code, source, email, account_id, discount_type, discount_value,
          min_subtotal, expires_at, created_by)
        VALUES (${code}, ${options.source}, ${options.email}, ${options.accountId},
          ${options.offer.discountType}, ${options.offer.discountValue}, ${options.offer.minSubtotal},
          ${options.offer.expiresAt || null}, ${options.createdBy})`;
      return code;
    } catch (error) {
      if (error instanceof Error && /UNIQUE constraint failed: promo_codes\.code/i.test(error.message)) continue;
      throw error;
    }
  }
  throw new Error("Could not allocate a unique promo code.");
}

function friendlyDate(day: string): string {
  return new Date(`${day}T00:00:00Z`).toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

/**
 * Sends the shopper their code. Delivery problems are logged and reported as
 * `false` so the code can still be shown on screen instead of being lost.
 */
async function sendPromoCodeEmail(options: {
  to: string;
  code: string;
  offer: PromoOffer;
  recipientName?: string;
  issuedByStore?: boolean;
}): Promise<boolean> {
  const label = promoDiscountLabel(options.offer);
  const shopUrl = `${publicSiteUrl()}/shop`;
  const terms = [
    options.offer.minSubtotal > 0
      ? `Valid on orders of ${formatUSD(options.offer.minSubtotal)} or more.`
      : "Valid on any purchase.",
    ...(options.offer.expiresAt ? [`Use it by ${friendlyDate(options.offer.expiresAt)}.`] : []),
    "It can be used once and is linked to this email address.",
  ];
  const greeting = options.recipientName?.trim() ? `Hi ${options.recipientName.trim()},` : "Hi,";
  const intro = options.issuedByStore
    ? `Kingdom Custom Print has issued you a discount code for ${label}.`
    : `Thanks for signing up! Here is your code for ${label} on your next purchase.`;
  const subject = options.issuedByStore
    ? `A ${label} code for you from Kingdom Custom Print`
    : `Your ${label} code from Kingdom Custom Print`;
  try {
    await sendEmail({
      to: options.to,
      subject,
      text: `${greeting}\n\n${intro}\n\n${options.code}\n\nEnter this code in the cart or at checkout, using this email address (${options.to}).\n\n${terms.join("\n")}\n\nReady to shop? ${shopUrl}\n\nKingdom Custom Print`,
      action: { label: "Start shopping", url: shopUrl },
    });
    return true;
  } catch (error) {
    console.error("Promo code email could not be sent:", error);
    return false;
  }
}

/**
 * Authoritative discount check. `email` is supplied at checkout so a code
 * only works for the shopper it was issued to. The returned discount never
 * exceeds the merchandise subtotal.
 */
export async function validatePromoCode(
  rawCode: unknown,
  subtotal: number,
  options: { email?: string } = {}
): Promise<PromoValidation> {
  const code = normalizePromoCode(rawCode);
  if (!code) return { ok: false, error: "Enter a discount code." };

  const [row] = await sql<PromoCodeDbRow[]>`
    SELECT code, source, email, account_id, discount_type, discount_value, min_subtotal,
      expires_at, created_at, created_by, used_at, used_order_reference, revoked_at
    FROM promo_codes WHERE code = ${code} LIMIT 1`;
  if (!row) return { ok: false, error: INVALID_CODE };
  if (row.revoked_at) return { ok: false, error: "That discount code is no longer available." };
  if (row.used_at) return { ok: false, error: "That discount code has already been used." };
  if (isPromoExpired(row.expires_at)) {
    return { ok: false, error: "That discount code has expired." };
  }

  const email = options.email?.trim().toLowerCase();
  if (email && row.email.trim().toLowerCase() !== email) {
    return {
      ok: false,
      error: "That discount code was issued for a different email address. Use the email address the code was sent to.",
    };
  }
  if (!Number.isFinite(subtotal) || subtotal <= 0) {
    return { ok: false, error: "Add an item to your cart to use a discount code." };
  }
  const offer = offerFromRow(row);
  if (subtotal < offer.minSubtotal) {
    return {
      ok: false,
      error: `Use this code on orders of ${formatUSD(offer.minSubtotal)} or more.`,
    };
  }
  const discount = computePromoDiscount(offer, subtotal);
  if (discount <= 0) return { ok: false, error: INVALID_CODE };
  return { ok: true, code: row.code, discount, label: promoDiscountLabel(offer) };
}

/**
 * Records a pop-up sign-up, gives the shopper a random one-time code for the
 * current offer and emails it to them. Signing up again with the same address
 * resends the same code while it is still valid.
 */
export async function subscribeToPromo(email: string): Promise<PromoSubscribeResult> {
  const address = email.trim().toLowerCase();
  const settings = await getSettings();
  const promo = settings.promoPopup;
  if (!promo.enabled || !promo.discountActive) {
    return { ok: false, error: "This offer isn't available right now. Please check back soon." };
  }
  if (isPromoExpired(promo.expiresAt)) {
    return { ok: false, error: "This offer has ended. Thanks for your interest!" };
  }

  await sql`
    INSERT INTO promo_subscribers (email) VALUES (${address})
    ON CONFLICT (email) DO NOTHING`;

  // Reuse the shopper's still-valid pop-up code instead of issuing endless
  // new ones to the same address.
  const today = new Date().toISOString().slice(0, 10);
  const [existing] = await sql<PromoCodeDbRow[]>`
    SELECT code, source, email, account_id, discount_type, discount_value, min_subtotal,
      expires_at, created_at, created_by, used_at, used_order_reference, revoked_at
    FROM promo_codes
    WHERE source = 'popup' AND email = ${address} AND used_at IS NULL AND revoked_at IS NULL
      AND (expires_at IS NULL OR expires_at >= ${today})
    ORDER BY created_at DESC, rowid DESC LIMIT 1`;

  let code: string;
  let offer: PromoOffer;
  if (existing) {
    code = existing.code;
    offer = offerFromRow(existing);
  } else {
    offer = {
      discountType: promo.discountType,
      discountValue: promo.discountValue,
      minSubtotal: promo.minSubtotal,
      expiresAt: promo.expiresAt,
    };
    code = await insertPromoCode({
      prefix: promo.codePrefix,
      source: "popup",
      email: address,
      accountId: null,
      offer,
      createdBy: "popup",
    });
  }
  const emailed = await sendPromoCodeEmail({ to: address, code, offer });
  if (!emailed) {
    return { ok: false, error: "We couldn't send your code by email right now. Please try again in a moment." };
  }
  return { ok: true };
}

/* -------------------------------------------------------------------------
   Registered members and admin-issued discounts
   ------------------------------------------------------------------------- */

export async function listRegisteredMembers(limit = 500): Promise<RegisteredMember[]> {
  const rows = await sql<{ id: number; email: string; name: string; created_at: string }[]>`
    SELECT id, email, name, created_at FROM customer_accounts
    WHERE email_verified = 1
    ORDER BY created_at DESC, id DESC
    LIMIT ${limit}`;
  return rows.map((row) => ({
    id: num(row.id),
    email: row.email,
    name: row.name,
    createdAt: row.created_at,
  }));
}

export async function listMemberDiscounts(limit = 100): Promise<AdminPromoCode[]> {
  const rows = await sql<PromoCodeDbRow[]>`
    SELECT pc.code, pc.source, pc.email, pc.account_id, pc.discount_type, pc.discount_value,
      pc.min_subtotal, pc.expires_at, pc.created_at, pc.created_by, pc.used_at,
      pc.used_order_reference, pc.revoked_at, ca.name AS member_name
    FROM promo_codes pc
    LEFT JOIN customer_accounts ca ON ca.id = pc.account_id
    WHERE pc.source = 'member'
    ORDER BY pc.created_at DESC, pc.rowid DESC
    LIMIT ${limit}`;
  return rows.map(toAdminPromoCode);
}

export type MemberDiscountResult =
  | { ok: true; discount: AdminPromoCode; emailed: boolean }
  | { ok: false; error: string };

/** Issues a random one-time code to a registered member and emails it to them. */
export async function issueMemberDiscount(input: {
  accountId: unknown;
  discountType?: unknown;
  discountValue?: unknown;
  minSubtotal?: unknown;
  expiresAt?: unknown;
}): Promise<MemberDiscountResult> {
  const accountId = Number(input.accountId);
  if (!Number.isSafeInteger(accountId) || accountId <= 0) {
    return { ok: false, error: "Choose a registered member." };
  }
  const [member] = await sql<{ id: number; email: string; name: string }[]>`
    SELECT id, email, name FROM customer_accounts
    WHERE id = ${accountId} AND email_verified = 1 LIMIT 1`;
  if (!member) return { ok: false, error: "That registered member could not be found." };

  const offer = parsePromoOffer({
    discountType: input.discountType,
    discountValue: input.discountValue,
    minSubtotal: input.minSubtotal,
    expiresAt: input.expiresAt,
  });
  if (!offer) {
    return { ok: false, error: "Check the discount amount, minimum order and expiry date and try again." };
  }

  const email = member.email.trim().toLowerCase();
  const code = await insertPromoCode({
    prefix: "MEMBER",
    source: "member",
    email,
    accountId: member.id,
    offer,
    createdBy: "admin",
  });
  const emailed = await sendPromoCodeEmail({
    to: email,
    code,
    offer,
    recipientName: member.name,
    issuedByStore: true,
  });
  return {
    ok: true,
    emailed,
    discount: {
      code,
      source: "member",
      email,
      memberName: member.name,
      offer: promoDiscountLabel(offer),
      discountType: offer.discountType,
      discountValue: offer.discountValue,
      minSubtotal: offer.minSubtotal,
      expiresAt: offer.expiresAt,
      status: "active",
      createdAt: new Date().toISOString(),
      usedAt: null,
      usedOrderReference: null,
      revokedAt: null,
    },
  };
}

/** Stops an unused member discount from being redeemed. */
export async function revokeMemberDiscount(rawCode: unknown): Promise<{ ok: boolean; error?: string }> {
  const code = normalizePromoCode(rawCode);
  if (!code) return { ok: false, error: "Choose a discount code to revoke." };
  const [row] = await sql<{ source: PromoCodeSource; used_at: string | null; revoked_at: string | null }[]>`
    SELECT source, used_at, revoked_at FROM promo_codes WHERE code = ${code} LIMIT 1`;
  if (!row || row.source !== "member") {
    return { ok: false, error: "That member discount could not be found." };
  }
  if (row.used_at) return { ok: false, error: "That code has already been used, so it can't be revoked." };
  if (row.revoked_at) return { ok: true };
  await sql`
    UPDATE promo_codes SET revoked_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
    WHERE code = ${code} AND revoked_at IS NULL AND used_at IS NULL`;
  return { ok: true };
}

/* -------------------------------------------------------------------------
   Storefront sign-up list
   ------------------------------------------------------------------------- */

export async function listPromoSubscribers(limit = 500): Promise<PromoSubscriber[]> {
  const rows = await sql<{
    email: string;
    created_at: string;
    code: string | null;
    discount_type: PromoDiscountType | null;
    discount_value: number | null;
    expires_at: string | null;
    used_at: string | null;
    revoked_at: string | null;
  }[]>`
    SELECT s.email, s.created_at, pc.code, pc.discount_type, pc.discount_value,
      pc.expires_at, pc.used_at, pc.revoked_at
    FROM promo_subscribers s
    LEFT JOIN promo_codes pc ON pc.code = (
      SELECT code FROM promo_codes
      WHERE source = 'popup' AND email = s.email
      ORDER BY created_at DESC, rowid DESC LIMIT 1
    )
    ORDER BY s.created_at DESC, s.id DESC
    LIMIT ${limit}`;
  return rows.map((row): PromoSubscriber => {
    if (!row.code || !row.discount_type) {
      return { email: row.email, createdAt: row.created_at, code: null, offer: "", status: "none", expiresAt: "" };
    }
    const status: PromoCodeStatus = promoCodeStatus({
      usedAt: row.used_at,
      revokedAt: row.revoked_at,
      expiresAt: row.expires_at,
    });
    return {
      email: row.email,
      createdAt: row.created_at,
      code: row.code,
      offer: promoDiscountLabel({ discountType: row.discount_type, discountValue: num(row.discount_value) }),
      status,
      expiresAt: row.expires_at ?? "",
    };
  });
}
