import { NextResponse } from "next/server";
import { requireAdmin } from "../_guard";
import { limitedJson } from "@/lib/limited-form-data";
import {
  issueMemberDiscount,
  listMemberDiscounts,
  listRegisteredMembers,
  revokeMemberDiscount,
} from "@/lib/promo";

export const dynamic = "force-dynamic";

/** Registered members and the discount codes issued to them. */
export async function GET(req: Request) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  try {
    const [members, discounts] = await Promise.all([listRegisteredMembers(), listMemberDiscounts()]);
    return NextResponse.json({ members, discounts });
  } catch (error) {
    console.error("Member discount list failed:", error);
    return NextResponse.json({ error: "Member discounts could not be loaded." }, { status: 500 });
  }
}

/** Issues a random one-time discount code to a registered member and emails it. */
export async function POST(req: Request) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  let body: Record<string, unknown>;
  try {
    const parsed = await limitedJson(req, 4096);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Invalid body");
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  try {
    const result = await issueMemberDiscount({
      accountId: body.accountId,
      discountType: body.discountType,
      discountValue: body.discountValue,
      minSubtotal: body.minSubtotal,
      expiresAt: body.expiresAt,
    });
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: 422 });
    return NextResponse.json({ ok: true, discount: result.discount, emailed: result.emailed });
  } catch (error) {
    console.error("Member discount issue failed:", error);
    return NextResponse.json(
      { error: "The discount code could not be issued. Please try again." },
      { status: 500 }
    );
  }
}

/** Revokes an unused member discount code. */
export async function PATCH(req: Request) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  let body: { code?: unknown };
  try {
    body = (await limitedJson(req, 4096)) as { code?: unknown };
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  try {
    const result = await revokeMemberDiscount(body?.code);
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: 422 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("Member discount revoke failed:", error);
    return NextResponse.json({ error: "The discount code could not be revoked. Please try again." }, { status: 500 });
  }
}
