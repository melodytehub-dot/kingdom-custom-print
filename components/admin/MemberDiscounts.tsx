"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { formatUSD } from "@/lib/pricing";
import {
  promoCodeStatusLabel,
  type AdminPromoCode,
  type PromoDiscountType,
  type RegisteredMember,
} from "@/lib/promo-types";

/**
 * Admin → Customers: issue random one-time discount codes to registered
 * member accounts and review or revoke the codes already issued.
 */
export default function MemberDiscounts() {
  const [members, setMembers] = useState<RegisteredMember[]>([]);
  const [discounts, setDiscounts] = useState<AdminPromoCode[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [accountId, setAccountId] = useState("");
  const [discountType, setDiscountType] = useState<PromoDiscountType>("percent");
  const [discountValue, setDiscountValue] = useState("10");
  const [minSubtotal, setMinSubtotal] = useState("0");
  const [expiresAt, setExpiresAt] = useState("");
  const [issuing, setIssuing] = useState(false);
  const [revoking, setRevoking] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [state, setState] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/admin/member-discounts")
      .then(async (response) => {
        const data = (await response.json().catch(() => ({}))) as {
          members?: RegisteredMember[];
          discounts?: AdminPromoCode[];
          error?: string;
        };
        if (!response.ok) throw new Error(data.error ?? "Member discounts could not be loaded.");
        if (cancelled) return;
        setMembers(Array.isArray(data.members) ? data.members : []);
        setDiscounts(Array.isArray(data.discounts) ? data.discounts : []);
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setLoadError(error instanceof Error ? error.message : "Member discounts could not be loaded.");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function issue(event: React.FormEvent) {
    event.preventDefault();
    if (issuing) return;
    if (!accountId) {
      setState({ tone: "error", text: "Choose a registered member first." });
      return;
    }
    setIssuing(true);
    setState(null);
    try {
      const response = await fetch("/api/admin/member-discounts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          accountId: Number(accountId),
          discountType,
          discountValue: Number(discountValue || 0),
          minSubtotal: Number(minSubtotal || 0),
          expiresAt,
        }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        discount?: AdminPromoCode;
        emailed?: boolean;
        error?: string;
      };
      if (!response.ok || !data.ok || !data.discount) {
        setState({ tone: "error", text: data.error ?? "The discount code could not be issued. Please try again." });
        return;
      }
      const issued = data.discount;
      setDiscounts((current) => [issued, ...current]);
      setState({
        tone: "ok",
        text: data.emailed
          ? `Code ${issued.code} issued to ${issued.email} and emailed to the member.`
          : `Code ${issued.code} issued to ${issued.email}. The email could not be sent, so share this code with the member directly.`,
      });
    } catch {
      setState({ tone: "error", text: "Network error. Check your connection and try again." });
    } finally {
      setIssuing(false);
    }
  }

  async function revoke(code: string) {
    if (revoking) return;
    setRevoking(code);
    setState(null);
    try {
      const response = await fetch("/api/admin/member-discounts", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      });
      const data = (await response.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!response.ok || !data.ok) {
        setState({ tone: "error", text: data.error ?? "The discount code could not be revoked. Please try again." });
        return;
      }
      setDiscounts((current) =>
        current.map((entry) =>
          entry.code === code ? { ...entry, status: "revoked", revokedAt: new Date().toISOString() } : entry
        )
      );
      setState({ tone: "ok", text: `Code ${code} revoked. It can no longer be used.` });
    } catch {
      setState({ tone: "error", text: "Network error. Check your connection and try again." });
    } finally {
      setRevoking(null);
    }
  }

  async function copy(code: string) {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(code);
      window.setTimeout(() => setCopied((current) => (current === code ? null : current)), 2000);
    } catch {
      setState({ tone: "error", text: `Copy ${code} manually from the table.` });
    }
  }

  return (
    <section aria-label="Member discounts" className="admin-member-discounts">
      <div className="admin-block-head">
        <div>
          <h2 className="h3">Member discounts</h2>
          <p className="small muted">
            Issue a random one-time discount code to a registered member. The code is linked to
            their account email, emailed to them, and works on any product.
          </p>
        </div>
      </div>

      {loading ? (
        <p className="small muted" role="status">Loading registered members…</p>
      ) : loadError ? (
        <p className="banner-note is-error" role="alert">{loadError}</p>
      ) : (
        <>
          {state ? (
            <p
              className={`banner-note${state.tone === "error" ? " is-error" : " is-ok"}`}
              role={state.tone === "error" ? "alert" : "status"}
            >
              {state.text}
            </p>
          ) : null}

          {members.length ? (
            <form className="member-discount-form" onSubmit={issue}>
              <div className="field-grid">
                <div className="field">
                  <label className="label" htmlFor="md-member">Registered member</label>
                  <select
                    id="md-member"
                    className="select"
                    value={accountId}
                    onChange={(event) => setAccountId(event.target.value)}
                    required
                  >
                    <option value="">Choose a member…</option>
                    {members.map((member) => (
                      <option key={member.id} value={member.id}>
                        {member.name ? `${member.name} — ${member.email}` : member.email}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label className="label" htmlFor="md-type">Discount type</label>
                  <select
                    id="md-type"
                    className="select"
                    value={discountType}
                    onChange={(event) => setDiscountType(event.target.value as PromoDiscountType)}
                  >
                    <option value="percent">Percentage off</option>
                    <option value="fixed">Fixed amount off (USD)</option>
                  </select>
                </div>
              </div>
              <div className="field-grid member-discount-grid">
                <div className="field">
                  <label className="label" htmlFor="md-value">
                    {discountType === "percent" ? "Percent off (1–100)" : "Amount off (USD)"}
                  </label>
                  <input
                    id="md-value"
                    className="input"
                    type="number"
                    min={discountType === "percent" ? 1 : 0.01}
                    max={discountType === "percent" ? 100 : 100000}
                    step={discountType === "percent" ? 1 : 0.01}
                    value={discountValue}
                    onChange={(event) => setDiscountValue(event.target.value)}
                    required
                  />
                </div>
                <div className="field">
                  <label className="label" htmlFor="md-min">Minimum order subtotal (USD)</label>
                  <input
                    id="md-min"
                    className="input"
                    type="number"
                    min={0}
                    step="0.01"
                    value={minSubtotal}
                    onChange={(event) => setMinSubtotal(event.target.value)}
                  />
                </div>
                <div className="field">
                  <label className="label" htmlFor="md-expiry">Expires (optional)</label>
                  <input
                    id="md-expiry"
                    className="input"
                    type="date"
                    value={expiresAt}
                    onChange={(event) => setExpiresAt(event.target.value)}
                  />
                </div>
              </div>
              <div className="form-actions">
                <button type="submit" className="btn btn-sm" disabled={issuing || !accountId}>
                  {issuing ? "Issuing…" : "Issue discount code"}
                </button>
                <span className="hint">Set the minimum to 0 to allow any purchase. Members can combine it with free shipping like any order.</span>
              </div>
            </form>
          ) : (
            <div className="admin-empty">
              <p className="small muted">
                No registered members yet. Members appear here after they create an account at{" "}
                <Link href="/account" className="link">/account</Link> and confirm their email address.
              </p>
            </div>
          )}

          {discounts.length ? (
            <div className="table-scroll member-discount-table">
              <table className="data-table">
                <caption className="sr-only">Discount codes issued to members</caption>
                <thead>
                  <tr>
                    <th scope="col">Member</th>
                    <th scope="col">Code</th>
                    <th scope="col">Offer</th>
                    <th scope="col">Status</th>
                    <th scope="col">Issued</th>
                    <th scope="col">Expires</th>
                    <th scope="col"><span className="sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody>
                  {discounts.map((discount) => (
                    <tr key={discount.code}>
                      <td data-label="Member">
                        <span className="wrap-anywhere">{discount.memberName || "—"}</span>
                        <span className="cell-sub wrap-anywhere">{discount.email}</span>
                      </td>
                      <td className="mono" data-label="Code">{discount.code}</td>
                      <td data-label="Offer">
                        {discount.offer}
                        {discount.minSubtotal > 0 ? (
                          <span className="cell-sub">Orders {formatUSD(discount.minSubtotal)}+</span>
                        ) : null}
                      </td>
                      <td data-label="Status">
                        <span className={`badge promo-status-${discount.status}`}>
                          {promoCodeStatusLabel(discount.status)}
                        </span>
                        {discount.usedOrderReference ? (
                          <span className="cell-sub">Order {discount.usedOrderReference}</span>
                        ) : null}
                      </td>
                      <td data-label="Issued">
                        <span className="cell-sub">{new Date(discount.createdAt).toLocaleDateString()}</span>
                      </td>
                      <td data-label="Expires">
                        <span className="cell-sub">{discount.expiresAt || "—"}</span>
                      </td>
                      <td>
                        {discount.status === "active" ? (
                          <div className="member-discount-actions">
                            <button
                              type="button"
                              className="link"
                              onClick={() => revoke(discount.code)}
                              disabled={revoking === discount.code}
                            >
                              {revoking === discount.code ? "Revoking…" : "Revoke"}
                            </button>
                            <button type="button" className="link" onClick={() => copy(discount.code)}>
                              {copied === discount.code ? "Copied" : "Copy"}
                            </button>
                          </div>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}
