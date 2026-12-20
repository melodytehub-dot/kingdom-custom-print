import { NextResponse } from "next/server";
import { authAttemptAllowed, sameOrigin } from "@/lib/customer-auth";
import { limitedJson } from "@/lib/limited-form-data";
import { subscribeToPromo } from "@/lib/promo";

export const dynamic = "force-dynamic";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/**
 * Records a pop-up sign-up, issues a random one-time code for the current
 * offer and emails it to the shopper.
 */
export async function POST(req: Request) {
  if (!sameOrigin(req)) {
    return NextResponse.json({ ok: false, error: "Invalid request origin." }, { status: 403 });
  }
  let body: { email?: unknown };
  try {
    body = (await limitedJson(req, 4096)) as { email?: unknown };
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid request." }, { status: 400 });
  }
  const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
  if (email.length > 254 || !EMAIL_RE.test(email)) {
    return NextResponse.json({ ok: false, error: "Enter a valid email address." }, { status: 422 });
  }
  try {
    if (!(await authAttemptAllowed(req, `promo:${email}`, 5))) {
      return NextResponse.json(
        { ok: false, error: "Too many sign-up attempts. Please wait a few minutes and try again." },
        { status: 429 }
      );
    }
    const result = await subscribeToPromo(email);
    if (!result.ok) return NextResponse.json({ ok: false, error: result.error }, { status: 422 });
    // The code is delivered only by email; never return it to the browser.
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("Promo sign-up failed:", error);
    return NextResponse.json(
      { ok: false, error: "We couldn't save your sign-up. Please try again." },
      { status: 500 }
    );
  }
}
