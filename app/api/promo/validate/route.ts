import { NextResponse } from "next/server";
import { sameOrigin } from "@/lib/customer-auth";
import { limitedJson } from "@/lib/limited-form-data";
import { round2 } from "@/lib/pricing";
import { validatePromoCode } from "@/lib/promo";

export const dynamic = "force-dynamic";

/**
 * Preview endpoint for the cart and checkout: tells the storefront what the
 * configured discount code is worth for the current subtotal. Checkout
 * re-validates the code against the database before charging.
 */
export async function POST(req: Request) {
  if (!sameOrigin(req)) {
    return NextResponse.json({ ok: false, error: "Invalid request origin." }, { status: 403 });
  }
  let body: { code?: unknown; subtotal?: unknown };
  try {
    body = (await limitedJson(req, 4096)) as { code?: unknown; subtotal?: unknown };
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid request." }, { status: 400 });
  }
  const subtotal = Number(body?.subtotal);
  if (!Number.isFinite(subtotal) || subtotal <= 0 || subtotal > 1_000_000) {
    return NextResponse.json(
      { ok: false, error: "Add an item to your cart to use a discount code." },
      { status: 400 }
    );
  }
  try {
    const result = await validatePromoCode(body.code, round2(subtotal));
    if (!result.ok) return NextResponse.json({ ok: false, error: result.error }, { status: 422 });
    return NextResponse.json({
      ok: true,
      code: result.code,
      discount: result.discount,
      label: result.label,
    });
  } catch (error) {
    console.error("Promo code validation failed:", error);
    return NextResponse.json(
      { ok: false, error: "We couldn't check that discount code. Check your connection and try again." },
      { status: 500 }
    );
  }
}
